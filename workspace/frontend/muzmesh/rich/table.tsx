import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export function DataTable({ title, columns, rows }: { title?: string; columns: string[]; rows: string[][] }) {
  return (
    <div>
      {title && <div className="mb-1 text-sm font-semibold">{title}</div>}
      <div className="max-h-96 overflow-auto rounded-md border border-border">
        <Table>
          <TableHeader className="bg-muted">
            <TableRow className="hover:bg-transparent">
              {columns.map((column, i) => <TableHead key={i} className="h-auto px-3 py-1.5 text-xs font-semibold whitespace-normal text-muted-foreground">{column}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, r) => (
              <TableRow key={r} className="hover:bg-transparent">
                {row.map((cell, c) => <TableCell key={c} className="px-3 py-1.5 whitespace-normal">{cell}</TableCell>)}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
