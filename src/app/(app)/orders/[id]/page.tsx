import { notFound } from "next/navigation";
import { requireApprovedProfile } from "@/lib/auth/session";
import { loadOrderDetail } from "@/lib/queries/order-detail";
import { OrderDetailView } from "@/components/orders/detail/OrderDetailView";

export const metadata = { title: "Order" };

/**
 * Order page. Anyone who can see the order in the orders list can open it (RLS decides);
 * what each person can do is decided per action (lib/orders/permissions.ts).
 */
export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireApprovedProfile();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const data = await loadOrderDetail(me, id);
  if (!data) notFound();
  return <OrderDetailView data={data} />;
}
