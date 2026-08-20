const marketplaceService = require("../services/marketplace.service");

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
      const data = await marketplaceService.buyResaleAsset(req.user.userId, req.params.id);
      res.json({ success: true, data });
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
}

module.exports = new MarketplaceController();
