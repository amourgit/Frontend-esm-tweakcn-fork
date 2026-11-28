import { getAppSession } from "@/lib/session";
import { redirect } from "next/navigation";
import { SettingsHeader } from "../components/settings-header";
import { DeleteAccountSection } from "./components/delete-account-section";

export default async function AccountPage() {
  const session = await getAppSession();

  if (!session) redirect("/editor/theme");

  return (
    <div>
      <SettingsHeader
        title="Account"
        description="Manage your account settings"
      />
      <DeleteAccountSection />
    </div>
  );
}
