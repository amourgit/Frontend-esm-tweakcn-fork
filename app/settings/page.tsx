import { getAppSession } from "@/lib/session";
import { redirect } from "next/navigation";

export default async function SettingsIndex() {
  const session = await getAppSession();

  if (!session) redirect("/editor/theme");

  redirect("/settings/themes");
}
