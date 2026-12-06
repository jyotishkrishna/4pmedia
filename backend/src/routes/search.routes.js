import { Router } from "express";
import { getNewsArticle, listNewsCategories, search } from "../controllers/search.controller.js";

const router = Router();

router.get("/", search);
router.get("/news/categories", listNewsCategories);
router.get("/news/:id", getNewsArticle);

export default router;
