"use client";

import { useSession } from "@/hooks/use-session";

export function UserInfo() {
  const { data: session } = useSession();

  return (
    <div className="flex flex-col space-y-0.5">
      <p className="text-sm leading-tight font-medium">{session?.user.name}</p>
      <p className="text-muted-foreground text-xs leading-tight">{session?.user.email}</p>
    </div>
  );
}
