import { Router } from "express";
import { EventsController } from "../controller/events.controller.js";

export const eventsRouter = Router();

eventsRouter.get("/", EventsController.stream);
eventsRouter.post("/broadcast", EventsController.broadcast);
