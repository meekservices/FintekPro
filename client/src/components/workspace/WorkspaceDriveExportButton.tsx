import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { ExternalLink, Loader2 } from "lucide-react";

export interface WorkspaceExportFilePayload {
	fileName: string;
	blob: Blob;
	sourceMimeType: string;
}

interface WorkspaceDriveExportButtonProps {
	label: string;
	convertToNative: "slide" | "sheet" | "doc";
	getFile: () => Promise<WorkspaceExportFilePayload>;
	clientCode?: string;
	variant?: "outline" | "default" | "secondary" | "ghost";
	size?: "sm" | "default" | "lg";
	className?: string;
	disabled?: boolean;
}

async function blobToBase64(blob: Blob): Promise<string> {
	const buf = await blob.arrayBuffer();
	const bytes = new Uint8Array(buf);
	let binary = "";
	const chunkSize = 0x8000;
	for (let i = 0; i < bytes.length; i += chunkSize) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
	}
	return btoa(binary);
}

/**
 * Reusable one-click "Open in Google Slides / Sheets / Docs" button.
 * Uploads generated advisor collateral to Google Workspace Shared Drive via
 * POST /api/google-workspace/drive/sync and opens the editable Workspace link.
 */
export function WorkspaceDriveExportButton({
	label,
	convertToNative,
	getFile,
	clientCode,
	variant = "outline",
	size = "sm",
	className = "",
	disabled = false,
}: WorkspaceDriveExportButtonProps) {
	const [isExporting, setIsExporting] = useState(false);
	const { toast } = useToast();

	const handleExport = async () => {
		setIsExporting(true);
		try {
			const file = await getFile();
			const contentBase64 = await blobToBase64(file.blob);
			const resp = (await apiRequest("POST", "/api/google-workspace/drive/sync", {
				fileName: file.fileName,
				contentBase64,
				sourceMimeType: file.sourceMimeType,
				convertToNative,
				clientCode,
			})) as {
				success?: boolean;
				data?: { webViewLink?: string; name?: string };
			};

			const link = resp?.data?.webViewLink;
			toast({
				title: "Synced to Google Workspace",
				description: `Opened ${resp?.data?.name || file.fileName} in Shared Drive.`,
			});
			if (link) {
				window.open(link, "_blank", "noopener,noreferrer");
			}
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : String(err);
			toast({
				title: "Google Workspace Export Failed",
				description: msg,
				variant: "destructive",
			});
		} finally {
			setIsExporting(false);
		}
	};

	return (
		<Button
			type="button"
			variant={variant}
			size={size}
			className={`gap-1.5 ${className}`}
			disabled={disabled || isExporting}
			onClick={handleExport}
			data-testid={`button-export-google-${convertToNative}`}
		>
			{isExporting ? (
				<Loader2 className="h-3.5 w-3.5 animate-spin" />
			) : (
				<ExternalLink className="h-3.5 w-3.5" />
			)}
			{label}
		</Button>
	);
}
