import {
  BarChart3,
  ChefHat,
  ClipboardList,
  MapPin,
  Truck,
  Users,
  type LucideIcon,
} from 'lucide-react';

export type OperationsNavItem = {
  href: '/orders' | '/customers' | '/kitchen' | '/delivery' | '/reports' | '/locations';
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
    description: 'Intake, totals and payment status',
    icon: ClipboardList,
  },
  {
    href: '/customers',
    label: 'Customers',
    shortLabel: 'People',
    description: 'Customer search, addresses and order history',
    icon: Users,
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
    description: 'Delivery queue, addresses and payment handoff',
    icon: Truck,
  },
  {
    href: '/reports',
    label: 'Reports',
    shortLabel: 'Reports',
    description: 'Booked sales, receipts and outstanding balances',
    icon: BarChart3,
  },
  {
    href: '/locations',
    label: 'Address Book',
    shortLabel: 'Places',
    description: 'Saved delivery locations and aliases',
    icon: MapPin,
  },
];
