(() => {
	if (window.location.hostname.toLowerCase() === "ca.fintekpro.com") {
		window.location.replace(
			`https://taxlegal.fintekpro.com${window.location.pathname}${window.location.search}${window.location.hash}`,
		);
		return;
	}
	try {
		const storedTheme = localStorage.getItem("fintekpro-theme");
		const prefersDark =
			window.matchMedia &&
			window.matchMedia("(prefers-color-scheme: dark)").matches;
		if (
			storedTheme === "dark" ||
			((!storedTheme || storedTheme === "system") && prefersDark)
		) {
			document.documentElement.classList.add("dark");
		}
	} catch (_e) {}

	const h = window.location.hostname;
	let pType = "main";
	if (h.startsWith("partner.")) pType = "partner";
	else if (h.startsWith("agent.")) pType = "agent";
	else if (h.startsWith("taxlegal.") || h.startsWith("ca.")) pType = "ca";
	else if (h.startsWith("admin.")) pType = "admin";

	const titleMap = {
		main: "FintekPro - Smart Financial Services Platform",
		partner: "FintekPro Partner | Certified Financial Advisor & MFD Cockpit",
		agent: "FintekPro Partner | Certified Financial Advisor & MFD Cockpit",
		ca: "TaxLegal | CA, CS & Advocate Practice Platform (Powered by FintekPro)",
		admin: "FintekPro Admin | Institutional Control Center",
	};
	if (titleMap[pType]) document.title = titleMap[pType];

	const iconMap = {
		main: "/icon-192.png",
		partner: "/icon-partner.png",
		agent: "/icon-agent.png",
		ca: "/icon-partner.png",
		admin: "/icon-admin.png",
	};
	const icon = iconMap[pType] || "/icon-192.png";
	const fav = document.getElementById("favicon-link");
	const ati = document.getElementById("apple-touch-icon-link");
	if (fav) fav.href = icon;
	if (ati) ati.href = icon;

	const can = document.querySelector('link[rel="canonical"]');
	if (can && window.location.origin) {
		can.href = window.location.origin + window.location.pathname;
	}
	const ogUrl = document.querySelector('meta[property="og:url"]');
	if (ogUrl && window.location.origin) {
		ogUrl.content = window.location.origin + window.location.pathname;
	}

	window.addEventListener("load", () => {
		fetch("/api/system/portal-meta")
			.then((r) => r.json())
			.then((meta) => {
				const dynIcon = iconMap[meta.portal_type] || icon;
				if (fav) fav.href = dynIcon;
				if (ati) ati.href = dynIcon;
				const tc = document.querySelector('meta[name="theme-color"]');
				if (tc && meta.primary_color) tc.content = meta.primary_color;
				const awt = document.querySelector(
					'meta[name="apple-mobile-web-app-title"]',
				);
				if (awt && meta.label) awt.content = meta.label;
				if (meta.label) document.title = `${meta.label} | FintekPro`;
			})
			.catch(() => {});
	});
})();
