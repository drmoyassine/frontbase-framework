/**
 * EdgeInfrastructurePanel
 * 
 * Dedicated page for Edge Infrastructure management.
 * AI Compute lists existing model sources. Provisioning remains in Edge Compute.
 * GPU/AI model management is integrated into Edge Compute via the deploy wizard.
 * 
 * Supports deep linking via URL search params:
 *   /edge?tab=compute
 *   /edge?tab=database
 *   /edge?tab=caching
 *   /edge?tab=queues
 */

import React from 'react';
import { AiCompute } from './AiCompute';
import { useSearchParams } from 'react-router-dom';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EdgeCachesForm } from './settings/shared/EdgeCachesForm';
import { EdgeDatabasesForm } from './settings/shared/EdgeDatabasesForm';
import { EdgeQueuesForm } from './settings/shared/EdgeQueuesForm';
import { EdgeVectorsForm } from './settings/shared/EdgeVectorsForm';
import { EdgeEnginesPanel } from './settings/shared/EdgeEnginesPanel';

const VALID_TABS = ['compute', 'ai', 'database', 'caching', 'queues', 'vectors'] as const;
type EdgeTab = typeof VALID_TABS[number];

export const EdgeInfrastructurePanel: React.FC = () => {
    const [searchParams, setSearchParams] = useSearchParams();
    const rawTab = searchParams.get('tab');
    const activeTab: EdgeTab = VALID_TABS.includes(rawTab as EdgeTab)
        ? (rawTab as EdgeTab)
        : 'compute';

    const handleTabChange = (value: string) => {
        setSearchParams({ tab: value }, { replace: true });
    };

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl font-bold tracking-tight">Infrastructure</h1>
                <p className="text-muted-foreground">
                    Manage your edge compute engines, databases, caches, and queues
                </p>
            </div>

            <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
                <TabsList className="grid h-auto w-full grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 lg:max-w-[1000px]">
                    <TabsTrigger value="compute">Edge Compute</TabsTrigger>
                    <TabsTrigger value="ai">AI Compute</TabsTrigger>
                    <TabsTrigger value="database">Edge Database</TabsTrigger>
                    <TabsTrigger value="caching">Edge Caching</TabsTrigger>
                    <TabsTrigger value="queues">Edge Queues</TabsTrigger>
                    <TabsTrigger value="vectors">Edge Vector</TabsTrigger>
                </TabsList>

                {/* Edge Compute (Engines + AI) Tab */}
                <TabsContent value="compute" className="space-y-6 mt-6">
                    <EdgeEnginesPanel withCard />
                </TabsContent>

                <TabsContent value="ai" className="mt-6">
                    <AiCompute />
                </TabsContent>

                {/* Edge Database Tab */}
                <TabsContent value="database" className="space-y-6 mt-6">
                    <EdgeDatabasesForm withCard />
                </TabsContent>

                {/* Edge Caching Tab */}
                <TabsContent value="caching" className="space-y-6 mt-6">
                    <EdgeCachesForm withCard />
                </TabsContent>

                {/* Edge Queues Tab */}
                <TabsContent value="queues" className="space-y-6 mt-6">
                    <EdgeQueuesForm withCard />
                </TabsContent>

                {/* Edge Vector Tab */}
                <TabsContent value="vectors" className="space-y-6 mt-6">
                    <EdgeVectorsForm withCard />
                </TabsContent>

            </Tabs>
        </div>
    );
};
