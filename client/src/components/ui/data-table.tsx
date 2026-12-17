import * as React from "react";
import {
	type CellData,
	type ColumnDef,
	type ColumnFiltersState,
	type ColumnVisibilityState,
	type PaginationState,
	type RowData,
	type SortingState,
	columnFilteringFeature,
	columnVisibilityFeature,
	createColumnHelper,
	createFilteredRowModel,
	createPaginatedRowModel,
	createSortedRowModel,
	filterFn_includesString,
	globalFilteringFeature,
	rowPaginationFeature,
	rowSelectionFeature,
	rowSortingFeature,
	sortFn_alphanumeric,
	sortFn_basic,
	sortFn_datetime,
	sortFn_text,
	tableFeatures,
	useTable,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
	ArrowDown,
	ArrowUp,
	ArrowUpDown,
	ChevronLeft,
	ChevronRight,
	ChevronsLeft,
	ChevronsRight,
	Columns3,
	Download,
	Search,
	X,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	TableBody,
	TableCell,
	TableDensityToggle,
	TableHead,
	TableHeader,
	TableRow,
	type TableDensity,
} from "@/components/ui/table";

/**
 * Shared static TanStack Table v9 feature registry for all FintekPro financial grids.
 */
export const fintekTableFeatures = tableFeatures({
	columnFilteringFeature,
	globalFilteringFeature,
	rowSortingFeature,
	rowPaginationFeature,
	columnVisibilityFeature,
	rowSelectionFeature,
	filteredRowModel: createFilteredRowModel(),
	sortedRowModel: createSortedRowModel(),
	paginatedRowModel: createPaginatedRowModel(),
	filterFns: {
		includesString: filterFn_includesString,
	},
	sortFns: {
		alphanumeric: sortFn_alphanumeric,
		basic: sortFn_basic,
		datetime: sortFn_datetime,
		text: sortFn_text,
	},
	columnMeta: {} as { align?: "left" | "center" | "right" },
});

export type FintekTableFeatures = typeof fintekTableFeatures;
export type FintekColumnDef<
	TData extends RowData,
	TValue extends CellData = CellData,
> = ColumnDef<FintekTableFeatures, TData, TValue>;

/**
 * Factory creating a strongly-typed TanStack Table v9 column helper bound to `fintekTableFeatures`.
 *
 * @purpose Simplifies type-safe column definitions across FintekPro desks without repeating feature generics.
 * @returns Typed `ColumnHelper<FintekTableFeatures, TData>`.
 * @edgeCases Stateless pure helper; declare resulting columns outside render or inside `useMemo`.
 */
export function createFintekColumnHelper<TData extends RowData>() {
	return createColumnHelper<FintekTableFeatures, TData>();
}

export interface ServerPaginationConfig {
	/** 1-indexed current page number (GCR v1.0 pagination contract). */
	page: number;
	/** Rows per page (`limit`). */
	limit: number;
	/** Total records available across all pages (`total`). */
	total: number;
	/** Callback fired when the user navigates to a new page. */
	onPageChange: (nextPage: number) => void;
	/** Optional callback fired when the user changes page size. */
	onLimitChange?: (nextLimit: number) => void;
}

export interface DataTableProps<TData extends RowData> {
	/** Column definitions adhering to TanStack Table v9 `FintekColumnDef<TData>` (compatible with `helper.columns([...])`). */
	columns: ReadonlyArray<FintekColumnDef<TData>>;
	/** Array of typed row items. */
	data: TData[];
	/** Optional toolbar title or desk label. */
	title?: string;
	/** Optional subtitle / provenance caption. */
	subtitle?: string;
	/** Search input placeholder. */
	searchPlaceholder?: string;
	/** Enables global search input in the toolbar (default `true`). */
	enableSearch?: boolean;
	/** Enables column visibility toggle menu (default `true`). */
	enableColumnVisibility?: boolean;
	/** Enables Compact / Normal / Relaxed density toggle (default `true`). */
	enableDensityToggle?: boolean;
	/** Enables RFC-4180 CSV export button (default `false`). */
	enableCsvExport?: boolean;
	/** Filename stem used for CSV export (default `"fintekpro-export"`). */
	exportFilename?: string;
	/** Initial grid density (default `"normal"`). */
	defaultDensity?: TableDensity;
	/** Enables pagination controls (default `true` unless `enableVirtualization` is `true`). */
	enablePagination?: boolean;
	/** Default client-side page size (default `25`). */
	defaultPageSize?: number;
	/** Optional server-controlled GCR v1.0 pagination (`page`, `limit`, `total`). */
	serverPagination?: ServerPaginationConfig;
	/** Enables `@tanstack/react-virtual` row virtualization for large datasets. */
	enableVirtualization?: boolean;
	/** Automatically activates virtualization when row count >= threshold (default `100`). */
	virtualizeThreshold?: number;
	/** Viewport height in pixels when virtualized (default `520`). */
	maxHeightPx?: number;
	/** Loading state; renders institutional skeleton rows. */
	isLoading?: boolean;
	/** Message shown when `data` has zero matching records. */
	emptyMessage?: string;
	/** Optional row click handler for drill-down drawers. */
	onRowClick?: (row: TData) => void;
	/** Optional custom right-aligned toolbar slot. */
	toolbarActions?: React.ReactNode;
	/** Optional CSS class for outer container. */
	className?: string;
}

/**
 * Escapes a value for RFC-4180 CSV output and neutralizes spreadsheet formula injection (`=`, `+`, `-`, `@`).
 *
 * @purpose Safely serializes cell values for institutional CSV download.
 * @param raw - Arbitrary cell value.
 * @returns Sanitized CSV cell string.
 * @edgeCases Prefixes leading formula triggers (`=`, `+`, `@`, `\t`, `\r`, non-numeric `-`) with a single quote to prevent CSV injection while preserving negative numbers.
 */
function escapeCsvValue(raw: unknown): string {
	if (raw === null || raw === undefined) return "";
	const str =
		typeof raw === "object" ? JSON.stringify(raw) : String(raw).trim();
	const isNegativeNumber = /^-\d+(\.\d+)?%?$/.test(str);
	const formulaSafe =
		!isNegativeNumber && /^[=+@\t\r-]/.test(str) ? `'${str}` : str;
	if (/[",\n\r]/.test(formulaSafe)) {
		return `"${formulaSafe.replace(/"/g, '""')}"`;
	}
	return formulaSafe;
}

/**
 * Institutional Financial Data Grid powered by `@tanstack/react-table` v9 and `@tanstack/react-virtual`.
 *
 * @purpose Provides Bloomberg/Aladdin-grade tabular rendering with multi-column sorting,
 *          instant global filtering, column visibility controls, density switching,
 *          60fps row virtualization for 10,000+ holdings/orders, GCR v1.0 pagination,
 *          and formula-safe CSV export.
 * @param props - Strongly typed `DataTableProps<TData, TValue>`.
 * @returns Accessible, theme-aware financial data grid component.
 * @edgeCases Gracefully handles empty datasets, loading skeletons, server-driven pagination,
 *            and dynamically adjusts virtual row heights across Compact/Normal/Relaxed densities.
 */
export function DataTable<TData extends RowData>({
	columns,
	data,
	title,
	subtitle,
	searchPlaceholder = "Filter records, tickers, ISINs…",
	enableSearch = true,
	enableColumnVisibility = true,
	enableDensityToggle = true,
	enableCsvExport = false,
	exportFilename = "fintekpro-export",
	defaultDensity = "normal",
	enablePagination,
	defaultPageSize = 25,
	serverPagination,
	enableVirtualization,
	virtualizeThreshold = 100,
	maxHeightPx = 520,
	isLoading = false,
	emptyMessage = "No matching records found.",
	onRowClick,
	toolbarActions,
	className,
}: DataTableProps<TData>) {
	const [sorting, setSorting] = React.useState<SortingState>([]);
	const [columnFilters, setColumnFilters] =
		React.useState<ColumnFiltersState>([]);
	const [globalFilter, setGlobalFilter] = React.useState("");
	const [columnVisibility, setColumnVisibility] =
		React.useState<ColumnVisibilityState>({});
	const [pagination, setPagination] = React.useState<PaginationState>({
		pageIndex: 0,
		pageSize: serverPagination?.limit ?? defaultPageSize,
	});
	const [density, setDensity] = React.useState<TableDensity>(defaultDensity);

	const isVirtualized =
		enableVirtualization ??
		(!serverPagination && data.length >= virtualizeThreshold);

	const useClientPagination =
		!isVirtualized && !serverPagination && (enablePagination ?? true);

	const table = useTable({
		features: fintekTableFeatures,
		data,
		columns,
		manualPagination: !useClientPagination,
		state: {
			sorting,
			columnFilters,
			globalFilter,
			columnVisibility,
			pagination,
		},
		onSortingChange: setSorting,
		onColumnFiltersChange: setColumnFilters,
		onGlobalFilterChange: setGlobalFilter,
		onColumnVisibilityChange: setColumnVisibility,
		onPaginationChange: setPagination,
	});

	const rows = isVirtualized
		? table.getPrePaginatedRowModel().rows
		: table.getRowModel().rows;
	const scrollContainerRef = React.useRef<HTMLDivElement>(null);

	const estimatedRowHeight =
		density === "compact" ? 34 : density === "relaxed" ? 54 : 42;

	const rowVirtualizer = useVirtualizer({
		count: isVirtualized ? rows.length : 0,
		getScrollElement: () => scrollContainerRef.current,
		estimateSize: () => estimatedRowHeight,
		getItemKey: (index) => rows[index]?.id ?? index,
		overscan: 12,
	});

	const virtualItems = isVirtualized ? rowVirtualizer.getVirtualItems() : [];
	const totalVirtualSize = isVirtualized ? rowVirtualizer.getTotalSize() : 0;
	const paddingTop =
		isVirtualized && virtualItems.length > 0 ? virtualItems[0].start : 0;
	const paddingBottom =
		isVirtualized && virtualItems.length > 0
			? totalVirtualSize - virtualItems[virtualItems.length - 1].end
			: 0;

	const handleExportCsv = React.useCallback(() => {
		const visibleLeafColumns = table
			.getVisibleLeafColumns()
			.filter((col) => col.id !== "actions" && col.id !== "select");
		const headers = visibleLeafColumns.map((col) => {
			const headerDef = col.columnDef.header;
			return escapeCsvValue(
				typeof headerDef === "string" ? headerDef : col.id,
			);
		});

		const exportRows = table.getPrePaginatedRowModel().rows;
		const csvLines = [
			headers.join(","),
			...exportRows.map((row) =>
				visibleLeafColumns
					.map((col) => escapeCsvValue(row.getValue(col.id)))
					.join(","),
			),
		];

		const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
		const blob = new Blob([csvLines.join("\n")], {
			type: "text/csv;charset=utf-8;",
		});
		const url = URL.createObjectURL(blob);
		const link = document.createElement("a");
		link.href = url;
		link.download = `${exportFilename}-${stamp}.csv`;
		document.body.appendChild(link);
		link.click();
		document.body.removeChild(link);
		URL.revokeObjectURL(url);
	}, [exportFilename, table]);

	const totalRecordCount =
		serverPagination?.total ?? table.getPrePaginatedRowModel().rows.length;

	return (
		<div
			className={cn("w-full space-y-3", className)}
			data-testid="institutional-data-table"
		>
			{/* Institutional Toolbar */}
			{(title ||
				enableSearch ||
				enableDensityToggle ||
				enableColumnVisibility ||
				enableCsvExport ||
				toolbarActions) && (
				<div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
					<div className="flex flex-1 flex-wrap items-center gap-2.5">
						{title && (
							<div className="mr-2">
								<h3 className="text-sm font-semibold tracking-tight text-foreground">
									{title}
								</h3>
								{subtitle && (
									<p className="text-xs text-muted-foreground">{subtitle}</p>
								)}
							</div>
						)}

						{enableSearch && (
							<div className="relative w-full sm:max-w-xs">
								<Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
								<Input
									value={globalFilter ?? ""}
									onChange={(e) => setGlobalFilter(e.target.value)}
									placeholder={searchPlaceholder}
									className="h-8 pl-8 pr-7 text-xs bg-muted/30"
									data-testid="data-table-search"
								/>
								{globalFilter && (
									<button
										type="button"
										aria-label="Clear filter"
										onClick={() => setGlobalFilter("")}
										className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
									>
										<X className="h-3.5 w-3.5" />
									</button>
								)}
							</div>
						)}
					</div>

					<div className="flex flex-wrap items-center gap-2">
						{toolbarActions}

						{enableDensityToggle && (
							<TableDensityToggle
								density={density}
								onDensityChange={setDensity}
							/>
						)}

						{enableColumnVisibility && (
							<DropdownMenu>
								<DropdownMenuTrigger asChild>
									<Button
										variant="outline"
										size="sm"
										className="h-8 gap-1.5 text-xs"
										data-testid="data-table-columns-btn"
									>
										<Columns3 className="h-3.5 w-3.5" />
										<span className="hidden sm:inline">Columns</span>
									</Button>
								</DropdownMenuTrigger>
								<DropdownMenuContent align="end" className="w-48">
									<DropdownMenuLabel className="text-xs">
										Visible Columns
									</DropdownMenuLabel>
									<DropdownMenuSeparator />
									{table
										.getAllColumns()
										.filter((column) => column.getCanHide())
										.map((column) => (
											<DropdownMenuCheckboxItem
												key={column.id}
												className="capitalize text-xs"
												checked={column.getIsVisible()}
												onCheckedChange={(value) =>
													column.toggleVisibility(Boolean(value))
												}
											>
												{typeof column.columnDef.header === "string"
													? column.columnDef.header
													: column.id}
											</DropdownMenuCheckboxItem>
										))}
								</DropdownMenuContent>
							</DropdownMenu>
						)}

						{enableCsvExport && (
							<Button
								variant="outline"
								size="sm"
								onClick={handleExportCsv}
								disabled={rows.length === 0}
								className="h-8 gap-1.5 text-xs"
								data-testid="data-table-export-csv"
							>
								<Download className="h-3.5 w-3.5" />
								<span className="hidden sm:inline">CSV</span>
							</Button>
						)}
					</div>
				</div>
			)}

			{/* Grid Surface */}
			<div
				ref={scrollContainerRef}
				style={isVirtualized ? { maxHeight: `${maxHeightPx}px` } : undefined}
				className="relative w-full overflow-auto rounded-lg border border-border bg-card shadow-sm"
			>
				<table
					className={cn(
						"w-full caption-bottom text-sm tabular-nums",
						density === "compact" && "text-xs",
					)}
				>
					<TableHeader className="sticky top-0 z-10 bg-muted/90 backdrop-blur-md">
						{table.getHeaderGroups().map((headerGroup) => (
							<TableRow key={headerGroup.id} className="hover:bg-transparent">
								{headerGroup.headers.map((header) => {
									const canSort = header.column.getCanSort();
									const sorted = header.column.getIsSorted();
									const align = header.column.columnDef.meta?.align ?? "left";
									return (
										<TableHead
											key={header.id}
											align={align}
											className={cn(
												density === "compact"
													? "h-8 px-2.5 py-1 text-[10.5px]"
													: density === "relaxed"
														? "h-11 px-4 py-2.5 text-xs"
														: "h-9 px-3 py-1.5 text-[11px]",
												canSort &&
													"cursor-pointer select-none hover:text-foreground transition-colors",
											)}
											onClick={
												canSort
													? header.column.getToggleSortingHandler()
													: undefined
											}
										>
											{header.isPlaceholder ? null : (
												<div
													className={cn(
														"inline-flex items-center gap-1",
														align === "right" && "justify-end",
													)}
												>
													<table.FlexRender header={header} />
													{canSort && (
														<span className="text-muted-foreground/70">
															{sorted === "asc" ? (
																<ArrowUp className="h-3 w-3 text-primary" />
															) : sorted === "desc" ? (
																<ArrowDown className="h-3 w-3 text-primary" />
															) : (
																<ArrowUpDown className="h-3 w-3 opacity-50" />
															)}
														</span>
													)}
												</div>
											)}
										</TableHead>
									);
								})}
							</TableRow>
						))}
					</TableHeader>

					<TableBody>
						{isLoading ? (
							Array.from({ length: 6 }).map((_, skeletonIdx) => (
								<TableRow key={`skeleton-${skeletonIdx}`}>
									{table.getVisibleLeafColumns().map((col) => (
										<TableCell
											key={`skeleton-cell-${skeletonIdx}-${col.id}`}
											className={
												density === "compact"
													? "p-2"
													: density === "relaxed"
														? "p-4"
														: "py-2.5 px-3"
											}
										>
											<Skeleton className="h-4 w-full" />
										</TableCell>
									))}
								</TableRow>
							))
						) : rows.length === 0 ? (
							<TableRow>
								<TableCell
									colSpan={table.getVisibleLeafColumns().length || 1}
									className="h-28 text-center text-xs text-muted-foreground"
								>
									{emptyMessage}
								</TableCell>
							</TableRow>
						) : isVirtualized ? (
							<>
								{paddingTop > 0 && (
									<tr>
										<td
											style={{ height: `${paddingTop}px` }}
											colSpan={table.getVisibleLeafColumns().length}
										/>
									</tr>
								)}
								{virtualItems.map((virtualRow) => {
									const row = rows[virtualRow.index];
									return (
										<TableRow
											key={row.id}
											data-state={row.getIsSelected() && "selected"}
											onClick={
												onRowClick
													? () => onRowClick(row.original)
													: undefined
											}
											className={cn(
												onRowClick && "cursor-pointer hover:bg-accent/50",
											)}
										>
											{row.getVisibleCells().map((cell) => (
												<TableCell
													key={cell.id}
													align={cell.column.columnDef.meta?.align ?? "left"}
													className={
														density === "compact"
															? "p-2 text-xs"
															: density === "relaxed"
																? "p-4 text-sm"
																: "py-2.5 px-3 text-sm"
													}
												>
													<table.FlexRender cell={cell} />
												</TableCell>
											))}
										</TableRow>
									);
								})}
								{paddingBottom > 0 && (
									<tr>
										<td
											style={{ height: `${paddingBottom}px` }}
											colSpan={table.getVisibleLeafColumns().length}
										/>
									</tr>
								)}
							</>
						) : (
							rows.map((row) => (
								<TableRow
									key={row.id}
									data-state={row.getIsSelected() && "selected"}
									onClick={
										onRowClick ? () => onRowClick(row.original) : undefined
									}
									className={cn(
										onRowClick && "cursor-pointer hover:bg-accent/50",
									)}
								>
									{row.getVisibleCells().map((cell) => (
										<TableCell
											key={cell.id}
											align={cell.column.columnDef.meta?.align ?? "left"}
											className={
												density === "compact"
													? "p-2 text-xs"
													: density === "relaxed"
														? "p-4 text-sm"
														: "py-2.5 px-3 text-sm"
											}
										>
											<table.FlexRender cell={cell} />
										</TableCell>
									))}
								</TableRow>
							))
						)}
					</TableBody>
				</table>
			</div>

			{/* Footer Telemetry & GCR v1.0 Pagination Controls */}
			<div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between text-xs text-muted-foreground">
				<div className="font-mono tabular-nums">
					{isVirtualized ? (
						<span>
							Showing all{" "}
							<strong className="text-foreground">
								{rows.length.toLocaleString()}
							</strong>{" "}
							records (Virtualized 60fps Grid)
						</span>
					) : serverPagination ? (
						<span>
							Page{" "}
							<strong className="text-foreground">
								{serverPagination.page}
							</strong>{" "}
							of{" "}
							<strong className="text-foreground">
								{Math.max(
									1,
									Math.ceil(serverPagination.total / serverPagination.limit),
								)}
							</strong>{" "}
							·{" "}
							<strong className="text-foreground">
								{serverPagination.total.toLocaleString()}
							</strong>{" "}
							total records
						</span>
					) : (
						<span>
							<strong className="text-foreground">
								{totalRecordCount.toLocaleString()}
							</strong>{" "}
							record{totalRecordCount === 1 ? "" : "s"}
						</span>
					)}
				</div>

				{serverPagination && (
					<div className="flex items-center gap-2">
						{serverPagination.onLimitChange && (
							<Select
								value={String(serverPagination.limit)}
								onValueChange={(v) =>
									serverPagination.onLimitChange?.(Number(v))
								}
							>
								<SelectTrigger className="h-7 w-[92px] text-xs font-mono">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{[10, 25, 50, 100].map((size) => (
										<SelectItem key={size} value={String(size)}>
											{size} / page
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						)}
						<div className="flex items-center gap-1">
							<Button
								variant="outline"
								size="icon"
								className="h-7 w-7"
								disabled={serverPagination.page <= 1}
								onClick={() => serverPagination.onPageChange(1)}
								aria-label="First page"
							>
								<ChevronsLeft className="h-3.5 w-3.5" />
							</Button>
							<Button
								variant="outline"
								size="icon"
								className="h-7 w-7"
								disabled={serverPagination.page <= 1}
								onClick={() =>
									serverPagination.onPageChange(serverPagination.page - 1)
								}
								aria-label="Previous page"
							>
								<ChevronLeft className="h-3.5 w-3.5" />
							</Button>
							<Button
								variant="outline"
								size="icon"
								className="h-7 w-7"
								disabled={
									serverPagination.page >=
									Math.ceil(serverPagination.total / serverPagination.limit)
								}
								onClick={() =>
									serverPagination.onPageChange(serverPagination.page + 1)
								}
								aria-label="Next page"
							>
								<ChevronRight className="h-3.5 w-3.5" />
							</Button>
							<Button
								variant="outline"
								size="icon"
								className="h-7 w-7"
								disabled={
									serverPagination.page >=
									Math.ceil(serverPagination.total / serverPagination.limit)
								}
								onClick={() =>
									serverPagination.onPageChange(
										Math.max(
											1,
											Math.ceil(
												serverPagination.total / serverPagination.limit,
											),
										),
									)
								}
								aria-label="Last page"
							>
								<ChevronsRight className="h-3.5 w-3.5" />
							</Button>
						</div>
					</div>
				)}

				{useClientPagination && table.getPageCount() > 1 && (
					<div className="flex items-center gap-2">
						<Select
							value={String(pagination.pageSize)}
							onValueChange={(v) => table.setPageSize(Number(v))}
						>
							<SelectTrigger className="h-7 w-[96px] text-xs font-mono">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{[10, 25, 50, 100].map((size) => (
									<SelectItem key={size} value={String(size)}>
										{size} / page
									</SelectItem>
								))}
							</SelectContent>
						</Select>

						<span className="font-mono tabular-nums">
							Page {pagination.pageIndex + 1} / {table.getPageCount()}
						</span>

						<div className="flex items-center gap-1">
							<Button
								variant="outline"
								size="icon"
								className="h-7 w-7"
								onClick={() => table.setPageIndex(0)}
								disabled={!table.getCanPreviousPage()}
								aria-label="First page"
							>
								<ChevronsLeft className="h-3.5 w-3.5" />
							</Button>
							<Button
								variant="outline"
								size="icon"
								className="h-7 w-7"
								onClick={() => table.previousPage()}
								disabled={!table.getCanPreviousPage()}
								aria-label="Previous page"
							>
								<ChevronLeft className="h-3.5 w-3.5" />
							</Button>
							<Button
								variant="outline"
								size="icon"
								className="h-7 w-7"
								onClick={() => table.nextPage()}
								disabled={!table.getCanNextPage()}
								aria-label="Next page"
							>
								<ChevronRight className="h-3.5 w-3.5" />
							</Button>
							<Button
								variant="outline"
								size="icon"
								className="h-7 w-7"
								onClick={() => table.setPageIndex(table.getPageCount() - 1)}
								disabled={!table.getCanNextPage()}
								aria-label="Last page"
							>
								<ChevronsRight className="h-3.5 w-3.5" />
							</Button>
						</div>
					</div>
				)}
			</div>
		</div>
	);
}
