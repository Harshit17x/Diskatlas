import React, { useEffect, useMemo, useState } from 'react';
import { PageHeader } from '../../components/common/PageHeader';
import { SessionSelect } from '../../components/common/SessionSelect';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { Tabs } from '../../components/common/Tabs';
import { DataTable } from '../../components/common/DataTable';
import { Modal } from '../../components/common/Modal';
import type { ColumnDef } from '@tanstack/react-table';
import type {
  DeveloperProjectItem,
  GlobalToolCacheItem,
} from '../../types/bindings';
import { useDeveloperStore } from '../../stores/developerStore';
import { useHistoryStore } from '../../stores/historyStore';
import { useRefresh } from '../../utils/refresh';
import { LoadError } from '../../components/common/LoadError';
import { formatBytes, formatNumber } from '../../utils/formatters';
import {
  Code2,
  Terminal,
  RotateCw,
  Cpu,
  Boxes,
  Info,
  Server,
  Package,
} from 'lucide-react';

export const DeveloperStorageView: React.FC = () => {
  const [activeTab, setActiveTab] = useState('projects');

  const {
    profile,
    docker,
    globalCaches,
    selectedProject,
    filterEcosystem,
    isLoading,
    fetchDeveloperStorage,
    setFilterEcosystem,
    setSelectedProject,
    error,
  } = useDeveloperStore();

  const { fetchSessions } = useHistoryStore();

  useEffect(() => {
    fetchSessions(1, 20);
    fetchDeveloperStorage();
  }, [fetchSessions, fetchDeveloperStorage]);
  useRefresh((change) => void fetchDeveloperStorage(change === 'deleted' ? profile?.sessionId : undefined));

  const handleSelectSession = (sid: string) => {
    fetchDeveloperStorage(sid);
  };

  const getEcosystemBadge = (ecosystem: string) => {
    if (ecosystem.includes('Node')) return <Badge variant="neutral" size="sm">Node.js</Badge>;
    if (ecosystem.includes('Rust')) return <Badge variant="neutral" size="sm">Rust</Badge>;
    if (ecosystem.includes('Python')) return <Badge variant="neutral" size="sm">Python</Badge>;
    if (ecosystem.includes('Java')) return <Badge variant="neutral" size="sm">Java</Badge>;
    if (ecosystem.includes('C/C++')) return <Badge variant="neutral" size="sm">C/C++</Badge>;
    if (ecosystem.includes('Multi-stack')) return <Badge variant="neutral" size="sm">{ecosystem}</Badge>;
    return <Badge variant="neutral" size="sm">{ecosystem || 'Git'}</Badge>;
  };

  const formatTimestamp = (ts: number | null) => {
    if (!ts) return '—';
    try {
      return new Date(ts * 1000).toLocaleDateString(undefined, {
        dateStyle: 'short',
      });
    } catch {
      return '—';
    }
  };

  const filteredProjects = profile?.projects.filter((p) => {
    if (!filterEcosystem || filterEcosystem === 'ALL') return true;
    return p.ecosystem.toLowerCase().includes(filterEcosystem.toLowerCase());
  }) || [];

  const projectColumns: ColumnDef<DeveloperProjectItem>[] = [
    {
      accessorKey: 'name',
      header: 'Project',
      cell: ({ row }) => (
        <div className="flex items-center gap-2 max-w-xs">
          <Code2 className="w-4 h-4 text-accent shrink-0" />
          <div className="truncate">
            <span className="font-semibold text-primary truncate block">{row.original.name}</span>
            <span className="text-2xs text-muted tabular-nums truncate block" title={row.original.rootPath}>
              {row.original.rootPath}
            </span>
          </div>
        </div>
      ),
    },
    {
      accessorKey: 'ecosystem',
      header: 'Technology',
      cell: ({ getValue }) => getEcosystemBadge(String(getValue())),
    },
    {
      accessorKey: 'dependencyBytes',
      header: 'Dependencies',
      cell: ({ getValue }) => {
        const val = Number(getValue());
        return val > 0 ? (
          <span className="tabular-nums text-xs">{formatBytes(val)}</span>
        ) : (
          <span className="text-muted text-xs tabular-nums">—</span>
        );
      },
    },
    {
      accessorKey: 'cacheBytes',
      header: 'Caches',
      cell: ({ getValue }) => {
        const val = Number(getValue());
        return val > 0 ? (
          <span className="tabular-nums text-secondary text-xs">{formatBytes(val)}</span>
        ) : (
          <span className="text-muted text-xs tabular-nums">—</span>
        );
      },
    },
    {
      accessorKey: 'buildOutputBytes',
      header: 'Build output',
      cell: ({ getValue }) => {
        const val = Number(getValue());
        return val > 0 ? (
          <span className="tabular-nums text-xs">{formatBytes(val)}</span>
        ) : (
          <span className="text-muted text-xs tabular-nums">—</span>
        );
      },
    },
    {
      accessorKey: 'totalBytes',
      header: 'Total',
      cell: ({ getValue }) => (
        <span className="tabular-nums whitespace-nowrap text-primary font-semibold text-xs">{formatBytes(Number(getValue()))}</span>
      ),
    },
    {
      accessorKey: 'lastModifiedAt',
      header: 'Last active',
      cell: ({ getValue }) => (
        <span className="text-muted text-xs tabular-nums">
          {formatTimestamp(getValue() as number | null)}
        </span>
      ),
    },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) => (
        <button
          onClick={() => setSelectedProject(row.original)}
          className="p-1 rounded text-secondary hover:text-primary hover:bg-elevated transition-colors"
          title="See this project"
        >
          <Info className="w-3.5 h-3.5" />
        </button>
      ),
    },
  ];

  const globalCacheColumns: ColumnDef<GlobalToolCacheItem>[] = [
    {
      accessorKey: 'tool',
      header: 'Tool',
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <Package className="w-3.5 h-3.5 text-accent" />
          <span className="font-medium text-primary">{row.original.tool}</span>
        </div>
      ),
    },
    {
      accessorKey: 'path',
      header: 'Location',
      cell: ({ getValue }) => (
        <span className="tabular-nums text-secondary text-xs truncate max-w-md block" title={String(getValue())}>
          {String(getValue())}
        </span>
      ),
    },
    {
      accessorKey: 'sizeBytes',
      header: 'Size',
      cell: ({ row }) => (
        <span className="tabular-nums text-primary font-semibold text-xs">{formatBytes(row.original.sizeBytes)}</span>
      ),
    },
  ];

  const foundCaches = useMemo(
    () => globalCaches.filter((c) => c.exists).sort((a, b) => b.sizeBytes - a.sizeBytes),
    [globalCaches],
  );
  const totalGlobalSize = globalCaches.reduce((acc, c) => acc + c.sizeBytes, 0);

  return (
    <div className="space-y-5">
      {/* 1. Header & Quick Actions */}
      <PageHeader
        title="Developer Storage"
        description="Projects, dependencies, build output, package caches and Docker."
      >
          <SessionSelect value={profile?.sessionId} onChange={handleSelectSession} />

          <Button
            variant="outline"
            size="sm"
            icon={<RotateCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />}
            onClick={() => fetchDeveloperStorage(profile?.sessionId, true)}
            disabled={isLoading}
            title="Look for projects again"
          >
            Refresh
          </Button>
      </PageHeader>

      <LoadError error={error} onRetry={() => void fetchDeveloperStorage()} />

      {/* 2. Top Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <Card padding="md">
          <div className="flex items-center justify-between text-secondary">
            <span className="text-2xs font-medium ">Projects</span>
            <Code2 className="w-3.5 h-3.5 text-accent" />
          </div>
          <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">
            {profile || !isLoading ? formatBytes(profile?.totalDeveloperBytes ?? 0) : '—'}
          </div>
          <span className="mt-1 block text-2xs text-muted tabular-nums">
            {profile || !isLoading ? `Across ${profile?.totalProjects ?? 0} repositories` : 'Measuring…'}
          </span>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between text-secondary">
            <span className="text-2xs font-medium ">Docker</span>
            <Boxes className="w-3.5 h-3.5 text-accent" />
          </div>
          <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">
            {docker?.isAvailable ? formatBytes(docker.totalBytes) : docker || !isLoading ? 'Not running' : '—'}
          </div>
          <span className="mt-1 block text-2xs text-muted tabular-nums truncate block" title={docker?.statusMessage}>
            {docker?.statusMessage || (isLoading ? 'Checking Docker…' : 'Could not check Docker')}
          </span>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between text-secondary">
            <span className="text-2xs font-medium ">Package caches</span>
            <Package className="w-3.5 h-3.5 text-secondary" />
          </div>
          <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">
            {isLoading && !profile ? '—' : formatBytes(totalGlobalSize)}
          </div>
          <span className="mt-1 block text-2xs text-muted tabular-nums">
            Cargo, npm, pnpm, Gradle, pip
          </span>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between text-secondary">
            <span className="text-2xs font-medium ">Ecosystems</span>
            <Cpu className="w-3.5 h-3.5 text-secondary" />
          </div>
          <div className="text-xl font-semibold tabular-nums tracking-tight text-primary mt-1">
            {profile || !isLoading ? profile?.ecosystems.length ?? 0 : '—'}
          </div>
          <span className="mt-1 block text-2xs text-muted tabular-nums">
            Languages and tools
          </span>
        </Card>
      </div>

      {/* 3. Ecosystem Breakdown Cards */}
      {profile && profile.ecosystems.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {profile.ecosystems.map((eco) => (
            <div
              key={eco.ecosystem}
              onClick={() => setFilterEcosystem(filterEcosystem === eco.ecosystem ? null : eco.ecosystem)}
              className={`p-3.5 rounded-lg border cursor-pointer transition duration-200 ease-out ${
                filterEcosystem === eco.ecosystem
                  ? 'bg-panel border-accent'
                  : 'bg-panel border-border hover:border-border-light'
              }`}
            >
              <div className="text-2xs font-semibold text-primary truncate">{eco.ecosystem}</div>
              <div className="text-sm font-semibold tabular-nums tracking-tight text-primary mt-0.5">
                {formatBytes(eco.totalBytes)}
              </div>
              <div className="text-3xs text-muted tabular-nums mt-0.5">
                {eco.projectCount} {eco.projectCount === 1 ? 'project' : 'projects'}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 4. Tabs Area */}
      <div className="space-y-3 pt-1">
        <Tabs
          tabs={[
            { id: 'projects', label: profile ? `Projects (${filteredProjects.length})` : 'Projects' },
            { id: 'docker', label: docker ? `Docker (${docker.isAvailable ? formatBytes(docker.totalBytes) : 'not running'})` : 'Docker' },
            { id: 'global', label: profile ? `Package caches (${formatBytes(totalGlobalSize)})` : 'Package caches' },
          ]}
          activeTab={activeTab}
          onChange={setActiveTab}
        />

        {/* Tab 1: Project-wise Table */}
        {activeTab === 'projects' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-semibold text-primary ">
                  Projects
                </h2>
                {filterEcosystem && (
                  <Badge variant="accent" size="sm">
                    Filtered: {filterEcosystem}
                  </Badge>
                )}
              </div>

              {/* Ecosystem filter dropdown */}
              <div className="flex items-center gap-2 text-xs">
                <span className="text-muted text-2xs">Show</span>
                <select
                  value={filterEcosystem || 'ALL'}
                  onChange={(e) => setFilterEcosystem(e.target.value === 'ALL' ? null : e.target.value)}
                  className="bg-panel border border-border rounded px-2 py-1 text-xs text-primary focus:outline-none focus:border-accent"
                >
                  <option value="ALL">All</option>
                  <option value="Node.js">Node.js / JS</option>
                  <option value="Rust">Rust / Cargo</option>
                  <option value="Python">Python</option>
                  <option value="Java">Java / Android</option>
                  <option value="C/C++">C / C++</option>
                </select>
              </div>
            </div>

            <DataTable
              columns={projectColumns}
              getPath={(row) => row.rootPath}
              data={filteredProjects}
              emptyMessage={
                isLoading
                  ? 'Looking for projects…'
                  : profile
                    ? 'No projects found in this scan. A project is a folder with a file like package.json, Cargo.toml or pom.xml, or a .git folder.'
                    : 'Scan your drive to see your projects here.'
              }
            />
          </div>
        )}

        {/* Tab 2: Docker */}
        {activeTab === 'docker' && (
          <div className="space-y-4">
            <div className="p-3 bg-elevated border border-border rounded flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Boxes className="w-5 h-5 text-accent" />
                <div>
                  <div className="font-semibold text-xs text-primary">Docker</div>
                  <div className="text-2xs text-muted">{docker?.statusMessage}</div>
                </div>
              </div>
              <Badge variant={docker?.isAvailable ? 'success' : 'neutral'} size="sm">
                {docker?.isAvailable ? 'Running' : 'Not running'}
              </Badge>
            </div>

            {docker?.isAvailable ? (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                <Card padding="md" className="space-y-1">
                  <span className="text-muted text-3xs font-semibold">Images</span>
                  <div className="text-lg font-semibold tabular-nums tracking-tight text-primary">
                    {formatBytes(docker.imagesBytes)}
                  </div>
                  <span className="text-2xs text-secondary tabular-nums">
                    {docker.imagesCount} images stored
                  </span>
                </Card>

                <Card padding="md" className="space-y-1">
                  <span className="text-muted text-3xs font-semibold">Containers</span>
                  <div className="text-lg font-semibold tabular-nums tracking-tight text-primary">
                    {formatBytes(docker.containersBytes)}
                  </div>
                  <span className="text-2xs text-secondary tabular-nums">
                    {docker.containersCount} containers
                  </span>
                </Card>

                <Card padding="md" className="space-y-1">
                  <span className="text-muted text-3xs font-semibold">Volumes</span>
                  <div className="text-lg font-semibold tabular-nums tracking-tight text-warning">
                    {formatBytes(docker.volumesBytes)}
                  </div>
                  <span className="text-2xs text-secondary tabular-nums">
                    {docker.volumesCount} persistent volumes
                  </span>
                </Card>

                <Card padding="md" className="space-y-1">
                  <span className="text-muted text-3xs font-semibold">Build cache</span>
                  <div className="text-lg font-semibold tabular-nums tracking-tight text-accent">
                    {formatBytes(docker.buildCacheBytes)}
                  </div>
                  <span className="text-2xs text-secondary tabular-nums">
                    BuildKit layer caches
                  </span>
                </Card>
              </div>
            ) : (
              <Card padding="lg" className="text-center py-8 space-y-2">
                <Server className="w-8 h-8 text-muted mx-auto" />
                <h3 className="text-sm font-semibold text-primary">Docker is not running</h3>
                <p className="text-xs text-muted max-w-sm mx-auto">
                  Start Docker to see its images, containers, volumes and build cache.
                </p>
              </Card>
            )}
          </div>
        )}

        {/* Tab 3: Global Package Manager & Tooling Caches */}
        {activeTab === 'global' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xs font-semibold text-primary ">
                  Package caches
                </h2>
                <p className="text-2xs text-muted">
                  Downloads your developer tools keep so they do not fetch them again.
                </p>
              </div>
              <Badge variant="accent" size="sm">
                Total: {formatBytes(totalGlobalSize)}
              </Badge>
            </div>

            <DataTable
              columns={globalCacheColumns}
              getPath={(row) => row.path}
              data={foundCaches}
              emptyMessage="No package caches found."
            />
          </div>
        )}
      </div>

      {/* 5. Project Breakdown Modal */}
      {selectedProject && (
        <Modal
          isOpen={true}
          onClose={() => setSelectedProject(null)}
          title={`Project: ${selectedProject.name}`}
          description={selectedProject.rootPath}
          maxWidth="lg"
          footer={
            <Button variant="ghost" onClick={() => setSelectedProject(null)}>
              Close
            </Button>
          }
        >
          <div className="space-y-4 text-xs">
            {/* Top stats */}
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2.5 bg-elevated border border-border rounded">
                <span className="text-muted block text-3xs ">Ecosystem</span>
                <span className="font-semibold text-primary text-sm mt-0.5 block">
                  {selectedProject.ecosystem}
                </span>
              </div>
              <div className="p-2.5 bg-elevated border border-border rounded">
                <span className="text-muted block text-3xs ">Total size</span>
                <span className="font-semibold tabular-nums tracking-tight text-primary text-sm mt-0.5 block">
                  {formatBytes(selectedProject.totalBytes)}
                </span>
              </div>
              <div className="p-2.5 bg-elevated border border-border rounded">
                <span className="text-muted block text-3xs ">Files</span>
                <span className="font-semibold tabular-nums text-primary text-sm mt-0.5 block">
                  {formatNumber(selectedProject.fileCount)}
                </span>
              </div>
            </div>

            {/* Storage roles distribution */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-primary ">
                Artifact Roles Breakdown
              </h3>

              <div className="p-3 bg-elevated border border-border rounded space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-secondary flex items-center gap-1.5">
                    <Package className="w-3.5 h-3.5 text-secondary" />
                    Dependencies (node_modules, venv, Pods)
                  </span>
                  <span className="tabular-nums text-warning font-semibold">
                    {formatBytes(selectedProject.dependencyBytes)}
                  </span>
                </div>

                <div className="flex justify-between items-center">
                  <span className="text-secondary flex items-center gap-1.5">
                    <Terminal className="w-3.5 h-3.5 text-accent" />
                    Caches (.next/cache, .vite, __pycache__, turbo)
                  </span>
                  <span className="tabular-nums text-secondary font-medium">
                    {formatBytes(selectedProject.cacheBytes)}
                  </span>
                </div>

                <div className="flex justify-between items-center">
                  <span className="text-secondary flex items-center gap-1.5">
                    <Boxes className="w-3.5 h-3.5 text-secondary" />
                    Build Outputs (target, dist, build, out)
                  </span>
                  <span className="tabular-nums text-danger font-semibold">
                    {formatBytes(selectedProject.buildOutputBytes)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
