"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
export function AutoUpdate() {
  const router = useRouter();
  useEffect(() => {
    const update = () => {
      if (!document.hidden) router.refresh();
    };
    const timer = setInterval(update, 60000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [router]);
  return null;
}
