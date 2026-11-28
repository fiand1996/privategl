import { Router } from "express";
import { HealthController } from "../controller/health.controller.js";

export const healthRouter = Router();

healthRouter.get("/", HealthController.check);
