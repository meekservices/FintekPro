/**
 * CLARA EA — My Account (/admin/clara-ea/account)
 *
 * Purpose: Admin's personal oversight inside CLARA EA: read-only Demat & Bank briefing, own-account
 *          delegation (draft + 2-step approval) and the prop desk Monthly Profit Target Mode.
 * Implementation: Reuses the account section of the Clara-EA control center.
 */
import ClaraEaControlCenterPage from "@/pages/admin/copilot/ea-control-center";

/** Purpose: Renders the My Account section. */
export default function ClaraEaAccountPage() {
	return <ClaraEaControlCenterPage section="account" />;
}
