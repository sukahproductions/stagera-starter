// The signed-in shop: its name and time zone from Stagera, and the clock.
import { createContext, useContext, type ReactNode } from "react";
import type { Me } from "../api/shapes";

export type ShopInfo = {
  name: string;
  timezone: string;
  now: () => Date;
  mode: string;
  enabledActions?: readonly string[];
  me?: Me["data"] | null;
  browserTimezone?: boolean;
};

const ShopContext = createContext<ShopInfo>({ name: "", timezone: "UTC", now: () => new Date(), mode: "live" });

export function ShopProvider({ value, children }: { value: ShopInfo; children: ReactNode }) {
  return <ShopContext.Provider value={value}>{children}</ShopContext.Provider>;
}

export function useShop(): ShopInfo {
  return useContext(ShopContext);
}
