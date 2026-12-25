import { BarChart3, ChefHat, ClipboardList, Truck, type LucideIcon } from 'lucide-react';

export type OperationsNavItem = {
  href: '/orders' | '/kitchen' | '/delivery' | '/reports';
  label: string;
  shortLabel: string;
  description: string;
  icon: LucideIcon;
};

export const operationsNavItems: OperationsNavItem[] = [
  {
    href: '/orders',
    label: 'Orders',
    shortLabel: 'Orders',
    description: 'Intake, customers, totals and payment status',
    icon: ClipboardList,
  },
  {
    href: '/kitchen',
    label: 'Kitchen',
    shortLabel: 'Kitchen',
    description: 'Preparation, packing and highly visible food notes',
    icon: ChefHat,
  },
  {
    href: '/delivery',
    label: 'Delivery',
    shortLabel: 'Deliver',
    description: 'Ready queue, trips, stops and payment handoff',
    icon: Truck,
  },
  {
    href: '/reports',
    label: 'Reports',
    shortLabel: 'Reports',
    description: 'Booked sales, receipts and outstanding balances',
    icon: BarChart3,
  },
];
