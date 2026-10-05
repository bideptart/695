import { useMemo } from "react";
import { useSelector } from "react-redux";
import type { RootState } from "@/services/redux/store";
import { can, readAccess, type AccessState } from "./access";

/**
 * What the signed-in administrator may see. A convenience for the screen: the
 * server's own gate is the control (access.ts).
 */
export const useAccess = (): { state: AccessState; can: (permission?: string | null) => boolean } => {
  const session = useSelector((root: RootState) => root.user?.user);
  return useMemo(() => {
    const state = readAccess(session);
    return { state, can: (permission?: string | null) => can(state, permission) };
  }, [session]);
};
