/**
 * Workspace generation preferences and tool overrides.
 */
import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';

import { agentSettingsApi } from '@/services/agentSettingsApi';
import { agentCatalogueApi } from '@/services/agentCatalogueApi';
import type {
  AgentSettings,
  AgentSettingsGeneral,
  SettingsSource,
  CatalogueResponse,
} from '@/types/agentSettings';

const INHERITED_LABEL: Record<SettingsSource, string> = {
  user: 'Your overrides',
  tenant: 'Inherited from tenant',
  profile: 'Inherited from admin profile',
  default: 'System defaults',
};

function equalSettings(a: AgentSettings, b: AgentSettings): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function WorkspaceAgentProfileSettings() {
  const [settings, setSettings] = useState<AgentSettings | null>(null);
  const [baseline, setBaseline] = useState<AgentSettings | null>(null);
  const [inheritedFrom, setInheritedFrom] = useState<SettingsSource>('default');
  const [canModifyTenant, setCanModifyTenant] = useState(false);
  const [scope, setScope] = useState<'user' | 'tenant'>('user');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Catalogue data for the Tools tab
  const [catalogue, setCatalogue] = useState<CatalogueResponse | null>(null);

  useEffect(() => {
    let cancelled = false;

    Promise.all([agentSettingsApi.get(), agentCatalogueApi.get()])
      .then(([settingsRes, catalogueRes]) => {
        if (cancelled) return;
        setSettings(settingsRes.settings);
        setBaseline(settingsRes.settings);
        setInheritedFrom(settingsRes.inherited_from);
        setCanModifyTenant(settingsRes.can_modify_tenant);
        setCatalogue(catalogueRes);
        setScope('user');
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Failed to load agent settings:', err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const hasChanges = !!settings && !!baseline && !equalSettings(settings, baseline);

  const updateGeneral = <K extends keyof AgentSettingsGeneral>(key: K, value: AgentSettingsGeneral[K]) => {
    setSettings((prev) => (prev ? { ...prev, general: { ...prev.general, [key]: value } } : prev));
  };

  const toggleMcpServer = (serverId: string, disabled: boolean) => {
    setSettings((prev) => {
      if (!prev) return prev;
      const disabledList = disabled
        ? [...prev.system.disabled_mcp_servers, serverId]
        : prev.system.disabled_mcp_servers.filter((id) => id !== serverId);
      return { ...prev, system: { ...prev.system, disabled_mcp_servers: disabledList } };
    });
  };

  const toggleSkill = (skillSlug: string, disabled: boolean) => {
    setSettings((prev) => {
      if (!prev) return prev;
      const disabledList = disabled
        ? [...prev.system.disabled_skills, skillSlug]
        : prev.system.disabled_skills.filter((slug) => slug !== skillSlug);
      return { ...prev, system: { ...prev.system, disabled_skills: disabledList } };
    });
  };

  const toggleCoreTool = (toolName: string, disabled: boolean) => {
    setSettings((prev) => {
      if (!prev) return prev;
      const disabledList = disabled
        ? [...prev.system.disabled_tools, toolName]
        : prev.system.disabled_tools.filter((name) => name !== toolName);
      return { ...prev, system: { ...prev.system, disabled_tools: disabledList } };
    });
  };

  const handleSave = async () => {
    if (!settings) return;
    setSaving(true);
    try {
      await agentSettingsApi.update({ ...settings, scope });
      toast.success(scope === 'tenant' ? 'Tenant defaults saved' : 'Settings saved');
      setBaseline(settings);
      setInheritedFrom(previous => scope === 'tenant' && previous === 'user' ? previous : scope);
    } catch (err: unknown) {
      const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
      const message = typeof detail === 'string' ? detail : 'Failed to save settings';
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    const target = scope === 'tenant' ? 'tenant-wide defaults' : 'your overrides';
    if (!window.confirm(`Reset ${target} to the lower layer? This cannot be undone.`)) return;
    setSaving(true);
    try {
      await agentSettingsApi.reset(scope);
      toast.success('Reset to defaults');
      const res = await agentSettingsApi.get();
      setSettings(res.settings);
      setBaseline(res.settings);
      setInheritedFrom(res.inherited_from);
    } catch (err) {
      console.error('Failed to reset settings:', err);
      toast.error('Failed to reset settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Agent profile and tools</CardTitle>
        {settings && <CardDescription>{INHERITED_LABEL[inheritedFrom]}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-4">
        {loading && <p role="status" className="text-sm text-muted-foreground">Loading agent settings…</p>}
        {!loading && (!settings || !catalogue) && (
          <p role="alert" className="text-sm text-destructive">Could not load agent settings. Reload the page to try again.</p>
        )}
        {settings && catalogue && (
          <fieldset disabled={saving} className="space-y-4">
            <legend className="sr-only">Agent profile and tools settings</legend>
            {canModifyTenant && (
              <label className="flex flex-wrap items-center gap-2 text-sm">
                Apply changes to
                <select className="rounded-md border bg-background px-2 py-1.5" value={scope}
                  onChange={(event) => setScope(event.target.value === 'tenant' ? 'tenant' : 'user')}>
                  <option value="user">Just me</option>
                  <option value="tenant">Entire tenant</option>
                </select>
              </label>
            )}
            <Tabs defaultValue="general" className="space-y-4">
              <TabsList aria-label="Agent profile and tools">
                <TabsTrigger value="general">Response settings</TabsTrigger>
                <TabsTrigger value="tools">Tools and integrations</TabsTrigger>
              </TabsList>
              <TabsContent value="general" className="mt-0 space-y-6">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="temperature">Temperature</Label>
                    <span className="text-muted-foreground text-sm tabular-nums">
                      {settings.general.temperature.toFixed(2)}
                    </span>
                  </div>
                  <Slider
                    id="temperature"
                    value={[settings.general.temperature]}
                    onValueChange={([v]) => updateGeneral('temperature', v)}
                    min={0}
                    max={2}
                    step={0.05}
                  />
                  <p className="text-muted-foreground text-xs">
                    Lower is focused and deterministic; higher is more creative.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="max_tokens">Max tokens</Label>
                  <Input
                    id="max_tokens"
                    type="number"
                    value={settings.general.max_tokens ?? ''}
                    onChange={(e) =>
                      updateGeneral('max_tokens', e.target.value ? parseInt(e.target.value, 10) : null)
                    }
                    min={1}
                    max={200000}
                    placeholder="Auto (model default)"
                  />
                  <p className="text-muted-foreground text-xs">
                    Maximum response length. Leave empty to use the model default.
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="top_p">Top P</Label>
                    <span className="text-muted-foreground text-sm tabular-nums">
                      {settings.general.top_p.toFixed(2)}
                    </span>
                  </div>
                  <Slider
                    id="top_p"
                    value={[settings.general.top_p]}
                    onValueChange={([v]) => updateGeneral('top_p', v)}
                    min={0}
                    max={1}
                    step={0.05}
                  />
                  <p className="text-muted-foreground text-xs">
                    Nucleus sampling — controls diversity via probability mass.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="timeout">Response timeout (seconds)</Label>
                  <Input
                    id="timeout"
                    type="number"
                    value={settings.general.timeout_seconds}
                    onChange={(e) =>
                      updateGeneral('timeout_seconds', parseInt(e.target.value, 10) || 60)
                    }
                    min={10}
                    max={600}
                  />
                </div>
              </TabsContent>

              <TabsContent value="tools" className="mt-0 space-y-6">
                {/* MCP Servers */}
                {catalogue.mcpServers.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold">MCP Servers</h3>
                    <p className="text-muted-foreground text-xs">
                      External servers that provide additional tools. Disable to prevent the agent from using them.
                    </p>
                    {catalogue.mcpServers.map((server) => (
                      <div key={server.id} className="flex items-center justify-between rounded-md border border-border p-3">
                        <div className="flex-1">
                          <div className="font-medium text-sm">{server.name}</div>
                          <div className="text-muted-foreground text-xs">{server.slug}</div>
                        </div>
                        <Switch
                          aria-label={server.name}
                          checked={!settings.system.disabled_mcp_servers.includes(server.id)}
                          onCheckedChange={(checked) => toggleMcpServer(server.id, !checked)}
                        />
                      </div>
                    ))}
                  </div>
                )}

                {/* Skills */}
                {catalogue.skills.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold">Skills</h3>
                    <p className="text-muted-foreground text-xs">
                      Pre-built skill bundles. Disable to prevent the agent from using them.
                    </p>
                    {catalogue.skills.map((skill) => (
                      <div key={skill.id} className="flex items-center justify-between rounded-md border border-border p-3">
                        <div className="flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-sm">{skill.name}</span>
                            {skill.isBuiltin && (
                              <span className="text-muted-foreground text-xs rounded bg-muted px-1.5 py-0.5">Built-in</span>
                            )}
                          </div>
                          <div className="text-muted-foreground text-xs">{skill.slug}</div>
                        </div>
                        <Switch
                          aria-label={skill.name}
                          checked={!settings.system.disabled_skills.includes(skill.slug)}
                          onCheckedChange={(checked) => toggleSkill(skill.slug, !checked)}
                        />
                      </div>
                    ))}
                  </div>
                )}

                {/* Core Tools */}
                {catalogue.coreTools.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold">Core Tools</h3>
                    <p className="text-muted-foreground text-xs">
                      Built-in tools for pages, styles, datasources, and more. Disable to prevent the agent from using them.
                    </p>
                    {catalogue.coreTools.map((tool) => (
                      <div key={tool.name} className="flex items-center justify-between rounded-md border border-border p-3">
                        <div className="flex-1">
                          <div className="font-medium text-sm">{tool.label}</div>
                          <div className="text-muted-foreground text-xs">{tool.category}</div>
                        </div>
                        <Switch
                          aria-label={tool.label}
                          checked={!settings.system.disabled_tools.includes(tool.name)}
                          onCheckedChange={(checked) => toggleCoreTool(tool.name, !checked)}
                        />
                      </div>
                    ))}
                  </div>
                )}

                {catalogue.mcpServers.length === 0 && catalogue.skills.length === 0 && catalogue.coreTools.length === 0 && (
                  <div className="bg-muted/50 text-muted-foreground rounded-lg p-4 text-sm text-center">
                    No tools or integrations available.
                  </div>
                )}
              </TabsContent>
            </Tabs>
            <div className="flex flex-wrap gap-2 border-t pt-4">
              <Button onClick={handleSave} disabled={!hasChanges || saving}>
                {saving ? 'Saving…' : 'Save profile and tools'}
              </Button>
              <Button variant="outline" onClick={handleReset} disabled={saving}>
                <RotateCcw className="mr-2 h-3.5 w-3.5" />
                Reset to inherited settings
              </Button>
            </div>
          </fieldset>
        )}
      </CardContent>
    </Card>
  );
}
