import { Router } from "express";
import { getNewsArticle, search } from "../controllers/search.controller.js";

const router = Router();

router.get("/", search);
router.get("/news/:id", getNewsArticle);

export default router;
