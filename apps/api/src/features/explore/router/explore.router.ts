import { Router } from "express";
import { SpaceRole } from "@repo/contracts";
import { ExploreController } from "../controller/explore.controller.js";
import { requireAuthOrApiKey } from "../../../common/middleware/auth.middleware.js";
import { requireSpaceRole } from "../../../common/middleware/space.middleware.js";

export const exploreRouter = Router();

exploreRouter.use(requireAuthOrApiKey);

exploreRouter.get("/highlights", requireSpaceRole(SpaceRole.VIEWER), ExploreController.getHighlights);
exploreRouter.get("/duplicates/summary", requireSpaceRole(SpaceRole.VIEWER), ExploreController.getDuplicatesSummary);
exploreRouter.get("/people-summary", requireSpaceRole(SpaceRole.VIEWER), ExploreController.getPeopleSummary);
exploreRouter.get("/gear", requireSpaceRole(SpaceRole.VIEWER), ExploreController.getGear);
exploreRouter.get("/places", requireSpaceRole(SpaceRole.VIEWER), ExploreController.listPlaces);
exploreRouter.get("/duplicates", requireSpaceRole(SpaceRole.VIEWER), ExploreController.getDuplicates);
exploreRouter.get("/pixel-duplicates", requireSpaceRole(SpaceRole.VIEWER), ExploreController.getPixelDuplicates);
exploreRouter.get("/near-duplicates", requireSpaceRole(SpaceRole.VIEWER), ExploreController.getNearDuplicates);
exploreRouter.post(
  "/duplicates/backfill-hashes",
  requireSpaceRole(SpaceRole.EDITOR),
  ExploreController.backfillHashes
);
exploreRouter.post(
  "/duplicates/backfill-perceptual-hashes",
  requireSpaceRole(SpaceRole.EDITOR),
  ExploreController.backfillPerceptualHashes
);
exploreRouter.post(
  "/duplicates/dismiss",
  requireSpaceRole(SpaceRole.EDITOR),
  ExploreController.dismissDuplicateGroup
);
exploreRouter.post(
  "/places/backfill",
  requireSpaceRole(SpaceRole.EDITOR),
  ExploreController.backfillPlaces
);
