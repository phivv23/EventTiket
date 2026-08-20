const { v4: uuidv4 } = require("uuid");
const pool = require("../config/database");
const redis = require("../config/redis");
const { acquireSeatLock, releaseSeatLock } = require("../security/luaScripts");

const EVENTS_CACHE_KEY = "cache:events:all";
const EVENTS_CACHE_TTL = 60; // 60 seconds

class EventService {
  /**
   * Get all active events with Redis caching (60s TTL)
   */
  async getAllEvents() {
    try {
      const cached = await redis.get(EVENTS_CACHE_KEY);
      if (cached) {
        return JSON.parse(cached);
      }
    } catch (_) {}

    const [events] = await pool.query(
      `SELECT e.*, v.name as venue_name, v.location as venue_location,
              p.resale_enabled, p.max_price_multiplier, p.platform_fee_percent, p.organizer_royalty_percent
       FROM events e
       LEFT JOIN venues v ON e.venue_id = v.id
       LEFT JOIN event_resale_policies p ON e.id = p.event_id
       ORDER BY e.start_at ASC`
    );

    try {
      await redis.set(EVENTS_CACHE_KEY, JSON.stringify(events), "EX", EVENTS_CACHE_TTL);
    } catch (_) {}

    return events;
  }

  /**
   * Get single event with O(1) Redis MGET seat lock batching
   */
  async getEventById(eventId) {
    const [events] = await pool.query(
      `SELECT e.*, v.name as venue_name, v.location as venue_location, v.total_capacity,
              p.resale_enabled, p.max_price_multiplier, p.platform_fee_percent, p.organizer_royalty_percent, p.cooldown_hours
       FROM events e
       LEFT JOIN venues v ON e.venue_id = v.id
       LEFT JOIN event_resale_policies p ON e.id = p.event_id
       WHERE e.id = ? OR e.slug = ?`,
      [eventId, eventId]
    );

    if (events.length === 0) throw new Error("Event not found");

    const event = events[0];

    // Parallel queries for categories, phases, sections, and seats
    const [
      [categories],
      [phases],
      [sections],
      [seats],
    ] = await Promise.all([
      pool.query("SELECT * FROM ticket_categories WHERE event_id = ?", [event.id]),
      pool.query("SELECT * FROM sales_phases WHERE event_id = ? ORDER BY starts_at ASC", [event.id]),
      pool.query("SELECT * FROM sections WHERE venue_id = ?", [event.venue_id]),
      pool.query(
        `SELECT s.*, sec.name as section_name, sec.id as section_id
         FROM seats s
         JOIN sections sec ON s.section_id = sec.id
         WHERE sec.venue_id = ?`,
        [event.venue_id]
      ),
    ]);

    // O(1) Redis MGET Pipeline for real-time seat lock state
    let processedSeats = seats;
    if (seats.length > 0) {
      try {
        const lockKeys = seats.map((seat) => `seat:${event.id}:${seat.id}`);
        const lockValues = await redis.mget(lockKeys);
        processedSeats = seats.map((seat, index) => ({
          ...seat,
          isTemporarilyLocked: Boolean(lockValues && lockValues[index]),
        }));
      } catch (err) {
        console.error("[EventService] Redis MGET seat lock err:", err.message);
        processedSeats = seats.map((seat) => ({ ...seat, isTemporarilyLocked: false }));
      }
    }

    return {
      ...event,
      categories,
      salesPhases: phases,
      sections,
      seats: processedSeats,
    };
  }

  async lockSeat(eventId, seatId, userId) {
    const seatKey = `seat:${eventId}:${seatId}`;
    const lockToken = "lck-" + uuidv4();
    const success = await acquireSeatLock(seatKey, lockToken, 600); // 10 minutes lock

    if (!success) {
      throw new Error("Ghế này đang được người khác giữ chỗ. Vui lòng chọn ghế khác.");
    }

    return { success: true, seatId, lockToken, expiresIn: 600 };
  }

  async unlockSeat(eventId, seatId, lockToken) {
    const seatKey = `seat:${eventId}:${seatId}`;
    if (!lockToken) {
      // Missing lock token – unauthorized attempt to unlock
      throw new Error('Lock token is required to unlock a seat');
    }
    const released = await releaseSeatLock(seatKey, lockToken);
    if (!released) {
      // Fallback: check if the key in redis is indeed the token or force release
      const currentVal = await redis.get(seatKey);
      if (currentVal === lockToken || !currentVal) {
        await redis.del(seatKey);
        return { success: true };
      }
    }
    return { success: released };
  }

  async createEvent(organizerId, eventData) {
    const organizerService = require("./organizer.service");
    const result = await organizerService.createEvent(organizerId, eventData);
    // Invalidate public events cache
    try {
      await redis.del(EVENTS_CACHE_KEY);
    } catch (_) {}
    return result;
  }
}

module.exports = new EventService();
