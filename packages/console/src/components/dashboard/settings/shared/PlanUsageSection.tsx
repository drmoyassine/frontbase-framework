/**
 * Renders the tenant's current plan usage, limits, and an upgrade/downgrade UI.
 * Integrates with Stripe Checkout for paid plans or automatically provisions free/default plans.
 */

import React, { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Loader2, Check, X, ExternalLink } from 'lucide-react';
import { useAuthStore } from '@/stores/auth';
import { tenantPlanApi } from '@/services/tenantPlanApi';
import { billingApi } from '@/services/billingApi';
import { STALE } from '@/lib/queryCache';
import type { Plan } from '@/services/adminPlansApi';
import { toast } from 'sonner';

const UNLIMITED = -1;

function fmtLimit(v: number | boolean): string {
    if (typeof v === 'boolean') return v ? 'Included' : 'Not included';
    return v === UNLIMITED ? 'Unlimited' : v.toLocaleString();
}

export const PlanUsageSection: React.FC = () => {
    const [pickerOpen, setPickerOpen] = useState(false);
    const role = useAuthStore(state => state.user?.role);
    const canManageBilling = role === 'owner' || role === 'admin';


    const { data, isLoading } = useQuery({
        queryKey: ['my-plan'],
        queryFn: () => tenantPlanApi.getMyPlan(),
        staleTime: STALE.DEFAULT,
        retry: 1,
        refetchOnWindowFocus: false,
    });
    const { data: publicData } = useQuery({
        queryKey: ['public-plans'],
        queryFn: () => tenantPlanApi.listPublicPlans(),
        enabled: pickerOpen && canManageBilling,
        staleTime: 60_000, // custom TTL (not a STALE tier)
        retry: 1,
        refetchOnWindowFocus: false,
    });

    const checkoutMutation = useMutation({
        mutationFn: (slug: string) => {
            return billingApi.createCheckoutSession(slug);
        },
        onSuccess: (data) => {
            window.location.href = data.url;
        },
        onError: (e: any) => toast.error(e.response?.data?.detail || 'Failed to initiate checkout'),
    });

    const portalMutation = useMutation({
        mutationFn: () => billingApi.createPortalSession(),
        onSuccess: (data) => {
            window.location.href = data.url;
        },
        onError: (e: any) => toast.error(e.response?.data?.detail || 'Failed to open billing portal'),
    });

    if (isLoading) {
        return <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;
    }
    if (!data?.plan) {
        return <p className="text-sm text-muted-foreground">No plan is associated with this workspace.</p>;
    }

    const { plan, limits, usage, pending_request } = data;
    const detailed = publicData?.detailed ?? [];

    return (
        <div className="space-y-6">
            {/* Current plan */}
            <Card>
                <CardHeader>
                    <div className="flex items-start justify-between">
                        <div>
                            <CardTitle className="flex items-center gap-2">
                                {plan.name}
                                {plan.highlighted && plan.badge && (
                                    <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-primary/10 text-primary uppercase">{plan.badge}</span>
                                )}
                            </CardTitle>
                            <CardDescription>{plan.description || 'Your current subscription plan.'}</CardDescription>
                        </div>
                        <div className="text-right">
                            <p className="text-2xl font-bold">{plan.price_display}<span className="text-sm font-normal text-muted-foreground">{plan.price_period}</span></p>
                        </div>
                    </div>
                </CardHeader>
                <CardContent className="space-y-4">
                    {/* Limits vs usage */}
                    <div className="space-y-3">
                        {Object.entries(limits).filter(([key, value]) => {
                            // Show feature flags + any limit we track usage for; hide dormant
                            // (disabled/unlimited) operational caps that have no usage counter.
                            if (typeof value !== 'number') return true;
                            if (usage[key] != null) return true;
                            return value !== UNLIMITED;
                        }).map(([key, value]) => {
                            const used = usage[key];
                            const isNum = typeof value === 'number';
                            const pct = isNum && value !== UNLIMITED && (value as number) > 0 && used != null
                                ? Math.min(100, (used / (value as number)) * 100) : null;
                            return (
                                <div key={key} className="space-y-1">
                                    <div className="flex justify-between text-sm">
                                        <span className="capitalize text-muted-foreground">{key.replace(/_/g, ' ')}</span>
                                        <span className="font-medium">
                                            {used != null && isNum ? `${used.toLocaleString()} / ` : ''}{fmtLimit(value)}
                                        </span>
                                    </div>
                                    {pct != null && <Progress value={pct} className="h-1.5" />}
                                </div>
                            );
                        })}
                    </div>

                    {canManageBilling && <div className="pt-2 flex gap-3">
                        <Button onClick={() => setPickerOpen(true)} variant="outline">Change plan</Button>
                        <Button 
                            onClick={() => portalMutation.mutate()} 
                            disabled={portalMutation.isPending}
                        >
                            {portalMutation.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                            Manage Billing <ExternalLink className="w-4 h-4 ml-2" />
                        </Button>
                    </div>}
                </CardContent>
            </Card>

            {/* Plan picker */}
            {canManageBilling && pickerOpen && (
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between">
                        <div>
                            <CardTitle>Choose a plan</CardTitle>
                            <CardDescription>Compare the available subscription plans.</CardDescription>
                        </div>
                        <Button variant="ghost" size="sm" onClick={() => setPickerOpen(false)}><X className="w-4 h-4" /></Button>
                    </CardHeader>
                    <CardContent>
                        {!publicData ? (
                            <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                {detailed.map((p: Plan) => {
                                    const current = p.slug === plan.slug;
                                    const upgrade = p.sort_order > plan.sort_order;
                                    return (
                                        <div key={p.id} className={`rounded-xl border p-4 flex flex-col gap-2 ${current ? 'border-primary ring-1 ring-primary' : 'border-border'}`}>
                                            <div className="flex items-center justify-between">
                                                <h4 className="font-semibold">{p.name}</h4>
                                                {current && <span className="text-[10px] font-semibold uppercase text-primary">Current</span>}
                                            </div>
                                            <p className="text-xl font-bold">{p.price_display}<span className="text-xs font-normal text-muted-foreground">{p.price_period}</span></p>
                                            <ul className="text-xs text-muted-foreground space-y-1 flex-1">
                                                {p.features.slice(0, 5).map((f, i) => (
                                                    <li key={i} className="flex items-center gap-1.5"><Check className="w-3 h-3 text-primary shrink-0" />{f}</li>
                                                ))}
                                            </ul>
                                            <Button size="sm" disabled={current || checkoutMutation.isPending}
                                                variant={upgrade ? 'default' : 'outline'}
                                                onClick={() => checkoutMutation.mutate(p.slug)}>
                                                {current ? 'Current plan' : (
                                                    <>{checkoutMutation.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                                                        {upgrade ? 'Upgrade' : 'Downgrade'}</>
                                                )}
                                            </Button>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                        \n                    </CardContent>
                </Card>
            )}
        </div>
    );
};

export default PlanUsageSection;
