import { Link } from "react-router";
import { DataTable, type DataTableColumn } from "../DataTable";
import type { ReferrerWithStats } from "../api";

type ReferrerCustomer = ReferrerWithStats["customers"][number];

// Nested expanded table: customers of one referrer. Kept non-sortable to
// preserve its minimal inline look.
const nestedColumns: DataTableColumn<ReferrerCustomer>[] = [
  { key: "name", header: "Nombre", render: (cu) => cu.name },
  {
    key: "email",
    header: "Email",
    cellClassName: "text-stone-500",
    render: (cu) => cu.email,
  },
  {
    key: "phone",
    header: "Teléfono",
    cellClassName: "text-stone-500",
    render: (cu) => cu.phone,
  },
  {
    key: "registered",
    header: "Registrado",
    cellClassName: "text-stone-500",
    render: (cu) => new Date(cu.registeredAt).toLocaleDateString(),
  },
  {
    key: "ficha",
    header: "Acciones",
    align: "right",
    render: (cu) => (
      <Link
        to={`/admin/customers/${cu.id}`}
        className="text-xs text-emerald-700 hover:text-emerald-900 hover:underline"
      >
        Ver ficha
      </Link>
    ),
  },
];

/**
 * Expanded row for the referrers desktop table: either the empty-message
 * paragraph or the nested customers DataTable (one referrer row in).
 */
export function renderExpandedRow(r: ReferrerWithStats) {
  return (
    r.customers.length === 0 ? (
      <p className="text-xs text-stone-500">Sin clientes asociados.</p>
    ) : (
      <DataTable
        columns={nestedColumns}
        rows={r.customers}
        getRowKey={(cu) => String(cu.id)}
        emptyMessage="Sin clientes asociados."
        tableClassName="min-w-[720px] text-xs"
        thClassName="px-0 py-1 font-normal text-stone-500"
        tdClassName="px-0 py-1"
      />
    )
  );
}
