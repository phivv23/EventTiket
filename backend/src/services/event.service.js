const { v4: uuidv4 } = require("uuid");
const pool = require("../config/database");
const redis = require("../config/redis");
const { acquireSeatLock, releaseSeatLock } = require("../security/luaScripts");

class EventService {
  async getAllEvents() {
    const [events] = await pool.query(
      `SELECT e.*, v.name as venue_name, v.location as venue_location,
              p.resale_enabled, p.max_price_multiplier, p.platform_fee_percent, p.organizer_royalty_percent
       FROM events e
       LEFT JOIN venues v ON e.venue_id = v.id
       LEFT JOIN event_resale_policies p ON e.id = p.event_id
       ORDER BY e.start_at ASC`
    );
    return events;
  }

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

    // Fetch categories
    const [categories] = await pool.query(
      "SELECT * FROM ticket_categories WHERE event_id = ?",
      [event.id]
    );

    // Fetch sales phases
    const [phases] = await pool.query(
      "SELECT * FROM sales_phases WHERE event_id = ? ORDER BY starts_at ASC",
      [event.id]
    );

    // Fetch venue sections & seats
    const [sections] = await pool.query(
      "SELECT * FROM sections WHERE venue_id = ?",
      [event.venue_id]
    );

    const [seats] = await pool.query(
      `SELECT s.*, sec.name as section_name, sec.id as section_id
       FROM seats s
       JOIN sections sec ON s.section_id = sec.id
       WHERE sec.venue_id = ?`,
      [event.venue_id]
    );

    // Overlay real-time Redis seat locks
    const processedSeats = await Promise.all(
      seats.map(async (seat) => {
        const lockKey = `seat:${event.id}:${seat.id}`;
        const isLocked = await redis.get(lockKey);
        return {
          ...seat,
          isTemporarilyLocked: Boolean(isLocked),
        };
      })
    );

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
    const released = await releaseSeatLock(seatKey, lockToken);
    return { success: released };
  }

  async createEvent(organizerId, eventData) {
    const organizerService = require("./organizer.service");
    return await organizerService.createEvent(organizerId, eventData);
  }
}

module.exports = new EventService();
