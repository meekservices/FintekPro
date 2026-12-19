/**
 * IRIS EA — My Account (/admin/iris-ea/account)
 *
 * Purpose: Admin's personal oversight inside IRIS EA: read-only Demat & Bank briefing, own-account
 *          delegation (draft + 2-step approval) and the prop desk Monthly Profit Target Mode.
 * Implementation: Reuses the account section of the Iris-EA control center.
 */
import IrisEaControlCenterPage from "@/pages/admin/copilot/ea-control-center";

/** Purpose: Renders the My Account section. */
export default function IrisEaAccountPage() {
	return <IrisEaControlCenterPage section="account" />;
}
