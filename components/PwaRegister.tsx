"use client";

import { useEffect } from "react";

/**
 * يسجّل الـ Service Worker حتى تعمل اللعبة أوفلاين بعد أول زيارة،
 * وتصبح قابلة للتثبيت على الشاشة الرئيسية.
 */
export function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;

    const register = () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // فشل التسجيل لا يمنع اللعب أونلاين
      });
    };

    if (document.readyState === "complete") {
      register();
    } else {
      window.addEventListener("load", register, { once: true });
      return () => window.removeEventListener("load", register);
    }
  }, []);

  return null;
}
