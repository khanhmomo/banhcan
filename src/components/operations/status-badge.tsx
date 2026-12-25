import { Badge } from '@/components/ui/badge';
import { paymentStatus, ready, type Order, type KitchenState } from '@/domain/operations';

export function OrderStatusBadge({ order }: { order: Order }) {
  if (order.state === 'assigned') return <Badge variant="secondary">Assigned</Badge>;
  if (order.state === 'delivered') return <Badge variant="success">Delivered</Badge>;
  if (order.state === 'picked_up') return <Badge variant="success">Picked up</Badge>;
  if (order.state === 'canceled') return <Badge variant="destructive">Canceled</Badge>;
  if (ready(order)) return <Badge variant="success">Ready</Badge>;
  return <Badge variant="warning">Preparing</Badge>;
}

export function PaymentStatusBadge({ order }: { order: Order }) {
  const status = paymentStatus(order);
  if (status === 'paid') return <Badge variant="success">Paid / $0 due</Badge>;
  if (status === 'partial') return <Badge variant="warning">Partial payment</Badge>;
  return <Badge variant="destructive">Unpaid</Badge>;
}

export function KitchenStateBadge({ state }: { state: KitchenState }) {
  if (state === 'packed') return <Badge variant="success">Packed</Badge>;
  if (state === 'prepared') return <Badge variant="secondary">Prepared</Badge>;
  return <Badge variant="warning">Pending</Badge>;
}
