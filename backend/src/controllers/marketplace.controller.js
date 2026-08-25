const marketplaceService = require("../services/marketplace.service");
const resaleSettlementService = require("../services/resale-settlement.service");
const payosService = require("../services/payos.service");

class MarketplaceController {
  async listAsset(req, res, next) {
    try {
      const { assetType, assetId, listingPrice } = req.body;
      const data = await marketplaceService.listAsset(req.user.userId, {
        assetType: assetType || "RTT",
        assetId,
        listingPrice: parseFloat(listingPrice),
      });
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async getListings(req, res, next) {
    try {
      const data = await marketplaceService.getActiveListings(req.query);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async buyListing(req, res, next) {
    try {
      const data = await marketplaceService.buyResaleAsset(
        req.user.userId,
        req.params.id,
        req.get("idempotency-key")
      );
      res.status(data.idempotent ? 200 : 201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async cancelListing(req, res, next) {
    try {
      const data = await marketplaceService.cancelListing(req.user.userId, req.params.id);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async getMyListings(req, res, next) {
    try {
      const data = await marketplaceService.getMyListings(req.user.userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async getMyResaleOrders(req, res, next) {
    try {
      const data = await resaleSettlementService.listMine(req.user.userId);
      res.json({ success: true, data });
    } catch (error) { next(error); }
  }

  async getResaleOperations(req, res, next) {
    try {
      const data = await resaleSettlementService.listOperations(req.query.limit);
      res.json({ success: true, data });
    } catch (error) { next(error); }
  }

  async getResaleOrder(req, res, next) {
    try {
      const data = await resaleSettlementService.getAuthorizedOrder(req.params.id, req.user);
      res.json({ success: true, data });
    } catch (error) { next(error); }
  }

  async createResalePayOSLink(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get("host")}`;
      const data = await payosService.createResalePaymentLink(req.params.id, req.user.userId, baseUrl);
      res.json({ success: true, data });
    } catch (error) { next(error); }
  }

  async completeResaleRefund(req, res, next) {
    try {
      const data = await resaleSettlementService.completeRefund(req.user.userId, req.params.id, {
        idempotencyKey: req.get("idempotency-key"),
        providerReference: req.body.providerReference,
        reason: req.body.reason,
      });
      res.status(data.idempotent ? 200 : 201).json({ success: true, data });
    } catch (error) { next(error); }
  }

  async approveResalePayout(req, res, next) {
    try {
      const data = await resaleSettlementService.approvePayout(req.user.userId, req.params.id, {
        idempotencyKey: req.get("idempotency-key"),
      });
      res.status(data.idempotent ? 200 : 201).json({ success: true, data });
    } catch (error) { next(error); }
  }

  async completeResalePayout(req, res, next) {
    try {
      const data = await resaleSettlementService.completePayout(req.user.userId, req.params.id, req.body);
      res.json({ success: true, data });
    } catch (error) { next(error); }
  }
}

module.exports = new MarketplaceController();
