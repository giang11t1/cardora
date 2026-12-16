"use client";

import { createContext, useContext } from "react";

export const GiftPreviewContext = createContext(false);
export const useGiftPreview = () => useContext(GiftPreviewContext);
