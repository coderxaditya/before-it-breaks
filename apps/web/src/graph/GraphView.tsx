import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { memo, useEffect, useMemo, useRef } from 'react';
import type { ImpactResult, Risk } from '@bib/engine';
import type { GraphResponse } from '../api.js';
import { useTheme } from '../theme/ThemeProvider.js';
import { DOMAIN_COLOR, GRAPH_COLORS, RISK_COLORS, STRENGTH_DASH } from '../ui/style.js';
import { layoutGraph, NODE_HEIGHT, NODE_WIDTH } from './layout.js';

type Status = 'idle' | 'root' | 'affected' | 'dimmed';

interface ComponentNodeData extends Record<string, unknown> {
  id: string;
  name: string;
  domain: string;
  status: Status;
  risk: Risk | null;
  depth: number;
  focused: boolean;
  runKey: number;
  /** Layout direction: handles sit on the sides impact enters and leaves. */
  vertical: boolean;
}

type ComponentNode = Node<ComponentNodeData, 'component'>;

/** Hop-by-hop reveal: each extra hop lights up a beat later. */
const HOP_DELAY_S = 0.35;

const ComponentNodeView = memo(function ComponentNodeView({ data }: NodeProps<ComponentNode>) {
  const { theme } = useTheme();
  const accent =
    data.status === 'root'
      ? GRAPH_COLORS[theme].root
      : data.risk !== null
        ? RISK_COLORS[theme][data.risk]
        : GRAPH_COLORS[theme].idleBorder;
  return (
    <motion.div
      key={data.runKey}
      initial={false}
      animate={{
        opacity: data.status === 'dimmed' ? 0.28 : 1,
        scale: data.status === 'affected' || data.status === 'root' ? [1, 1.08, 1] : 1,
      }}
      transition={{
        delay: data.status === 'affected' ? data.depth * HOP_DELAY_S : 0,
        duration: 0.4,
      }}
      style={{
        width: NODE_WIDTH,
        height: NODE_HEIGHT,
        borderColor: accent,
        borderWidth: data.status === 'idle' || data.status === 'dimmed' ? 1 : 2.5,
        boxShadow: data.focused ? `0 0 0 4px ${accent}33` : undefined,
      }}
      className="flex items-stretch overflow-hidden rounded-images border bg-white text-left"
      title={`${data.id} ${data.name} (${data.domain})`}
    >
      <Handle type="target" position={data.vertical ? Position.Top : Position.Left} />
      <span
        className="w-1.5 shrink-0"
        style={{ background: DOMAIN_COLOR[data.domain] ?? '#b7b7bb' }}
      />
      <span className="flex min-w-0 flex-1 flex-col justify-center px-2">
        <span className="flex items-center gap-1.5 font-display text-[12px] font-semibold text-graphite-1000">
          {data.id}
          {data.status === 'root' && (
            <span className="rounded-pills bg-graphite-1000 px-1.5 text-[9px] text-white">
              CHANGE
            </span>
          )}
          {data.risk !== null && (
            <span
              className="rounded-pills px-1.5 text-[9px] font-bold text-white"
              style={{ background: RISK_COLORS[theme][data.risk] }}
            >
              {data.risk.toUpperCase()}
            </span>
          )}
        </span>
        <span className="truncate text-[11px] text-graphite-600">{data.name}</span>
      </span>
      <Handle type="source" position={data.vertical ? Position.Bottom : Position.Right} />
    </motion.div>
  );
});

const nodeTypes = { component: ComponentNodeView };

/** After each simulation, zoom to the changed component and everything it exposes. */
function FitToBlastRadius({ ids, runKey }: { ids: string[]; runKey: number }) {
  const { fitView } = useReactFlow();
  // Ids live in a ref (they may contain any character); the effect re-runs only when the run
  // or the set of nodes changes, not on every render.
  const idsRef = useRef(ids);
  idsRef.current = ids;
  const key = `${String(runKey)}|${String(ids.length)}|${ids[0] ?? ''}`;
  useEffect(() => {
    // Wait a frame so freshly highlighted nodes are measured before fitting to them.
    const timer = setTimeout(() => {
      void fitView({
        nodes: idsRef.current.map((id) => ({ id })),
        duration: 600,
        // React Flow 13 reads a bare number as pixels; a percentage keeps a margin at any size.
        padding: '8%',
        maxZoom: 1.2,
      });
    }, 60);
    return () => {
      clearTimeout(timer);
    };
  }, [key, fitView]);
  return null;
}

interface GraphViewProps {
  graph: GraphResponse;
  /** Identifies the graph, so each graph gets (and caches) its own layout. */
  graphKey: string;
  rootIds: readonly string[];
  results: ImpactResult[] | null;
  focusedId: string | null;
  runKey: number;
  onSelect: (componentId: string) => void;
}

export function GraphView({
  graph,
  graphKey,
  rootIds,
  results,
  focusedId,
  runKey,
  onSelect,
}: GraphViewProps) {
  const layout = useQuery({ queryKey: ['layout', graphKey], queryFn: () => layoutGraph(graph) });
  const { theme } = useTheme();
  const chrome = GRAPH_COLORS[theme];
  const riskColor = RISK_COLORS[theme];

  const byId = useMemo(() => new Map((results ?? []).map((r) => [r.componentId, r])), [results]);
  // Edges on any reported path, and on the focused component's path.
  const pathEdges = useMemo(
    () => new Set((results ?? []).flatMap((r) => r.pathEdges.map((e) => e.edgeId))),
    [results],
  );
  const focusedEdges = useMemo(
    () =>
      new Set(
        focusedId === null ? [] : (byId.get(focusedId)?.pathEdges.map((e) => e.edgeId) ?? []),
      ),
    [byId, focusedId],
  );

  const nodes = useMemo<ComponentNode[]>(() => {
    if (layout.data === undefined) return [];
    const { positions, direction } = layout.data;
    return graph.components.map((c) => {
      const result = byId.get(c.id);
      const status: Status =
        rootIds.includes(c.id) && results !== null
          ? 'root'
          : result !== undefined
            ? 'affected'
            : results !== null
              ? 'dimmed'
              : 'idle';
      return {
        id: c.id,
        type: 'component',
        position: positions[c.id] ?? { x: 0, y: 0 },
        data: {
          id: c.id,
          name: c.name,
          domain: c.domain,
          status,
          risk: result?.risk ?? null,
          depth: result?.depth ?? 0,
          focused: focusedId === c.id,
          runKey,
          vertical: direction === 'DOWN',
        },
      };
    });
  }, [layout.data, graph.components, byId, rootIds, results, focusedId, runKey]);

  const edges = useMemo<Edge[]>(
    () =>
      graph.dependencies.map((d) => {
        const onPath = pathEdges.has(d.id);
        const focused = focusedEdges.has(d.id);
        const color = onPath
          ? riskColor[d.edgeRisk]
          : results === null
            ? chrome.idleEdge
            : chrome.dimEdge;
        return {
          id: d.id,
          source: d.providerId,
          target: d.consumerId,
          animated: focused,
          label: focused ? `${d.id} ${d.contractType}` : undefined,
          markerEnd: { type: MarkerType.ArrowClosed, color, width: 14, height: 14 },
          style: {
            stroke: color,
            strokeWidth: focused ? 3 : onPath ? 2 : 1,
            strokeDasharray: STRENGTH_DASH[d.strength],
          },
          zIndex: onPath ? 1 : 0,
        };
      }),
    [graph.dependencies, pathEdges, focusedEdges, results, chrome, riskColor],
  );

  if (layout.isError) return <p className="p-4 text-sm text-risk-high">Layout failed.</p>;
  if (layout.data === undefined)
    return <p className="p-4 text-sm text-graphite-600">Laying out graph…</p>;

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      nodesDraggable={false}
      nodesConnectable={false}
      fitView
      fitViewOptions={{ padding: '4%' }}
      minZoom={0.15}
      onNodeClick={(_event, node) => {
        onSelect(node.id);
      }}
      forceColorMode={theme}
    >
      {rootIds.length > 0 && results !== null && (
        <FitToBlastRadius
          ids={[...rootIds, ...results.map((r) => r.componentId)]}
          runKey={runKey}
        />
      )}
      <Background gap={24} color={chrome.grid} />
      <Controls showInteractive={false} />
      <MiniMap
        className="!hidden lg:!block"
        pannable
        zoomable
        nodeColor={(n) => {
          const risk = byId.get(n.id)?.risk;
          return rootIds.includes(n.id)
            ? chrome.root
            : risk !== undefined
              ? riskColor[risk]
              : chrome.idleBorder;
        }}
      />
    </ReactFlow>
  );
}
