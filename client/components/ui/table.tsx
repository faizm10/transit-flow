import type { ComponentProps } from "react";
import {
  Table as AstryxTable,
  TableCell as AstryxTableCell,
  TableHeaderCell,
} from "@astryxdesign/core/Table";
import { cn } from "@/lib/utils";

export { TableHeader, TableBody, TableRow } from "@astryxdesign/core/Table";

export function TableContainer({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("w-full overflow-x-auto", className)} {...props} />;
}

export function Table(props: ComponentProps<typeof AstryxTable>) {
  return <AstryxTable density="compact" hasHover className="w-full" {...props} />;
}

export function TableHead({ className, numeric, ...props }:
  ComponentProps<typeof TableHeaderCell> & { numeric?: boolean }) {
  return <TableHeaderCell scope="col" className={cn(numeric && "text-right tabular-nums", className)} {...props} />;
}

export function TableCell({ className, numeric, ...props }:
  ComponentProps<typeof AstryxTableCell> & { numeric?: boolean }) {
  return <AstryxTableCell className={cn(numeric && "text-right tabular-nums", className)} {...props} />;
}
