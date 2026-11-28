import { useSession } from "@/hooks/use-session";
import { useAuthStore } from "@/store/auth-store";
import { PostLoginActionType } from "./use-post-login-action";

export function useGuards() {
  const { checkValidSession } = useSessionGuard();

  return {
    checkValidSession,
  };
}

export function useSessionGuard() {
  const { data: session } = useSession();
  const { openAuthDialog } = useAuthStore();

  const checkValidSession = (
    mode: "signin" | "signup" = "signin",
    postLoginActionType?: PostLoginActionType,
    postLoginActionData?: any
  ) => {
    if (!session) {
      openAuthDialog(mode, postLoginActionType, postLoginActionData);
      return false;
    }

    return true;
  };

  return {
    checkValidSession,
  };
}
