import { z } from "zod";
import { templates } from "./catalog.ts";

export const templateSlugSchema = z.enum(templates.map(({ slug }) => slug));
