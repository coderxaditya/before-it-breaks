import { useState } from 'react';
import type { ChangeType } from '@bib/engine';
import type { GraphSource } from '../graphSource.js';
import { RiskBadge } from '../ui/RiskBadge.js';

export type Destination = 'simulate' | 'benchmark' | 'evidence' | 'import';

interface HomeProps {
  source: GraphSource | null;
  onNavigate: (tab: Destination) => void;
  onSimulate: (componentId: string, changeType: ChangeType) => void;
}

const FAQ: [string, string][] = [
  [
    'How is a risk label decided?',
    'By six fixed rules, applied exactly as written. A change hits the components that depend on it (only those using the broken contract, unless it is switched off entirely). Each dependency is High, Degraded or Uncertain from its strength and evidence; a path is as strong as its weakest link, and the strongest path wins.',
  ],
  [
    'Does it predict outages?',
    'No. It simulates risk exposure from the declared dependencies, so you can see what a change could reach and test it before it ships. It never claims a component will fail.',
  ],
  [
    'What does Uncertain mean?',
    'The path relies on a dependency whose strength is unknown or that was only inferred. Rather than guess, the tool says so and names the exact links to confirm with their owners.',
  ],
  [
    'What about cycles in the graph?',
    'Each component is settled once, at its strongest path, and a path never revisits a component, so the analysis always terminates and every reported path is simple.',
  ],
  [
    'Can it read my own codebase?',
    'Yes. Upload a zipped repository: services and the calls, events and data they share are discovered (or, for a single app, its modules and imports), and analysed with the same engine. Nothing is executed or stored.',
  ],
  [
    'Is there any AI deciding the result?',
    'No. Every label comes from a deterministic engine; the same input always gives the same answer, and each one comes with its path and the rule that set it.',
  ],
];

/**
 * Landing screen in the New_UI language: centred editorial hero with a pill "quick simulate"
 * field, pastel showcase cards for each tool, an unboxed rules split, a graphite FAQ band and a
 * graphite footer. Everything links into the working screens.
 */
export function Home({ source, onNavigate, onSimulate }: HomeProps) {
  const components = source?.graph.components ?? [];
  const changeTypes = source?.graph.changeTypes ?? [];
  // The graph may still be loading on first render: until the user picks, follow the default.
  const [picked, setPicked] = useState<string | null>(null);
  const fallback = components.some((c) => c.id === 'S034') ? 'S034' : (components[0]?.id ?? '');
  const componentId =
    picked !== null && components.some((c) => c.id === picked) ? picked : fallback;
  const setComponentId = setPicked;
  const [changeType, setChangeType] = useState<ChangeType>('Unavailable');

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {/* Hero */}
      <section className="mx-auto max-w-[1176px] px-6 pt-20 pb-16 text-center">
        <p className="eyebrow">Change-impact analysis · INNOVEDAM 2026 · PS-04</p>
        <h1 className="mx-auto mt-4 max-w-3xl text-[40px] leading-[1.13] font-semibold text-graphite-1000 sm:text-display">
          See what breaks before you ship it.
        </h1>
        <p className="mx-auto mt-5 max-w-2xl font-display text-base leading-[1.6] text-graphite-800">
          Pick a component and a change. Before It Breaks follows every dependency, labels each
          exposed component High, Degraded or Uncertain, and shows the path and the rule behind
          every label.
        </p>

        <form
          aria-label="Quick simulate"
          className="mx-auto mt-10 flex max-w-3xl flex-col gap-2 rounded-[32px] border border-graphite-1000 bg-white p-2 shadow-field sm:flex-row sm:items-center sm:rounded-pills"
          onSubmit={(e) => {
            e.preventDefault();
            if (componentId !== '') onSimulate(componentId, changeType);
          }}
        >
          <label className="flex-1 text-left">
            <span className="sr-only">Component to change</span>
            <select
              value={componentId}
              onChange={(e) => {
                setComponentId(e.target.value);
              }}
              className="w-full rounded-pills bg-transparent px-4 py-2 text-sm text-graphite-1000 focus:outline-none"
            >
              {components.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id} · {c.name}
                </option>
              ))}
            </select>
          </label>
          <span aria-hidden="true" className="hidden h-6 w-px bg-graphite-100 sm:block" />
          <label className="flex-1 text-left">
            <span className="sr-only">Type of change</span>
            <select
              value={changeType}
              onChange={(e) => {
                setChangeType(e.target.value as ChangeType);
              }}
              className="w-full rounded-pills bg-transparent px-4 py-2 text-sm text-graphite-1000 focus:outline-none"
            >
              {changeTypes.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn-primary" disabled={componentId === ''}>
            Simulate impact
          </button>
        </form>
        <p className="mt-4 text-sm text-graphite-600">
          {source === null
            ? 'Loading the dependency graph…'
            : `${source.label}: ${String(source.graph.components.length)} components · ${String(source.graph.dependencies.length)} dependencies`}
        </p>
      </section>

      {/* Product showcase */}
      <section className="mx-auto grid max-w-[1176px] gap-6 px-6 pb-16 md:grid-cols-2">
        <Showcase
          surface="bg-sunlit-gold"
          title="Simulate a change"
          copy="Watch exposure spread hop by hop across the graph, then read each path, the deciding rule and a test plan."
          action="Open the simulator"
          onAction={() => {
            onNavigate('simulate');
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <RiskBadge risk="High" />
            <span className="font-mono text-xs text-graphite-800">S034 → S032</span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <RiskBadge risk="Degraded" />
            <span className="font-mono text-xs text-graphite-800">S034 → S032 → S037</span>
          </div>
          <p className="mt-3 text-xs text-graphite-600">
            R5: weakest link on the strongest path is L062
          </p>
        </Showcase>

        <Showcase
          surface="bg-lavender-panel"
          title="Import a codebase"
          copy="Drop a zipped repository. Services, calls, events and shared databases are discovered and analysed the same way."
          action="Import a repository"
          onAction={() => {
            onNavigate('import');
          }}
        >
          <p className="font-mono text-xs text-graphite-800">orders → payments · API · Hard</p>
          <p className="mt-1 font-mono text-xs text-graphite-800">
            orders → inventory · API · Soft
          </p>
          <p className="mt-1 font-mono text-xs text-graphite-800">analytics → orders · Event</p>
          <p className="mt-3 text-xs text-graphite-600">567 MB zip → 1.2 MB of source uploaded</p>
        </Showcase>

        <Showcase
          surface="bg-mist"
          title="Benchmark mode"
          copy="Upload held-out changes in the practice schema and get every exposed pair at once, exported as CSV, XLSX or JSON."
          action="Run a benchmark"
          onAction={() => {
            onNavigate('benchmark');
          }}
        >
          <div className="grid grid-cols-3 gap-3 text-center">
            <Stat value="36" label="changes" />
            <Stat value="90" label="pairs" />
            <Stat value="1.000" label="F1 vs hand key" />
          </div>
        </Showcase>

        <Showcase
          surface="bg-soft-apricot"
          title="Dependency evidence"
          copy="Check every declared dependency against observed calls: what is confirmed by traffic, never seen, or worth confirming first."
          action="See the evidence"
          onAction={() => {
            onNavigate('evidence');
          }}
        >
          <div className="grid grid-cols-3 gap-3 text-center">
            <Stat value="105" label="observed" />
            <Stat value="2" label="never seen" />
            <Stat value="33" label="to confirm" />
          </div>
        </Showcase>
      </section>

      {/* Editorial split: unboxed copy beside a framed product panel */}
      <section className="mx-auto grid max-w-[1176px] items-center gap-12 px-6 pb-20 md:grid-cols-2">
        <div>
          <p className="eyebrow">Rules, not guesses</p>
          <h2 className="mt-3 text-[32px] leading-[1.13] font-semibold text-graphite-1000 md:text-section-heading">
            Every label has a reason you can read.
          </h2>
          <p className="mt-5 text-base leading-[1.6] text-graphite-800">
            A deterministic engine applies the workbook's rules literally. It was checked four
            independent ways, including every possible change on the graph, so the same question
            always gets the same, explainable answer.
          </p>
          <button
            type="button"
            className="btn-primary mt-6"
            onClick={() => {
              onNavigate('simulate');
            }}
          >
            Try it on the practice data
          </button>
        </div>
        <div className="rounded-images bg-white p-6 shadow-frame">
          <ol className="space-y-3 text-sm text-graphite-800">
            {[
              ['R1', 'Impact flows from a provider to the components that depend on it.'],
              [
                'R2',
                'Unavailable hits every first-hop contract; an incompatible change, only its own.',
              ],
              ['R3', 'After the first hop, any contract type carries the impact.'],
              [
                'R4',
                'Hard + confirmed is High, Soft is Degraded, Unknown or inferred is Uncertain.',
              ],
              ['R5', 'A path is as strong as its weakest link; the strongest path wins.'],
            ].map(([rule, text]) => (
              <li key={rule} className="flex gap-3">
                <span className="w-8 shrink-0 font-display font-semibold text-violet">{rule}</span>
                <span>{text}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* FAQ: graphite inversion */}
      <section className="bg-graphite-1000 px-6 py-20">
        <div className="mx-auto max-w-3xl">
          <h2 className="text-center text-card-heading font-medium text-white">Questions</h2>
          <div className="mt-8">
            {FAQ.map(([question, answer]) => (
              <details key={question} className="group border-b border-graphite-900 py-6">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 font-display text-xl font-medium text-white">
                  {question}
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="h-5 w-5 shrink-0 text-white transition-transform group-open:rotate-180"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
                  </svg>
                </summary>
                <p className="mt-6 text-base leading-[1.6] text-graphite-200">{answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <Footer onNavigate={onNavigate} />
    </div>
  );
}

function Showcase({
  surface,
  title,
  copy,
  action,
  onAction,
  children,
}: {
  surface: string;
  title: string;
  copy: string;
  action: string;
  onAction: () => void;
  children: React.ReactNode;
}) {
  return (
    <article className={`flex flex-col gap-6 rounded-cards p-6 ${surface}`}>
      <div className="rounded-images bg-white p-5 shadow-frame">{children}</div>
      <div className="flex flex-1 flex-col gap-3">
        <h3 className="text-card-heading font-semibold text-graphite-1000">{title}</h3>
        <p className="text-base leading-[1.6] text-graphite-800">{copy}</p>
        <div className="mt-auto pt-2">
          <button type="button" className="btn-primary" onClick={onAction}>
            {action}
          </button>
        </div>
      </div>
    </article>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <p className="font-display text-2xl font-semibold text-graphite-1000">{value}</p>
      <p className="text-xs text-graphite-600">{label}</p>
    </div>
  );
}

function Footer({ onNavigate }: { onNavigate: (tab: Destination) => void }) {
  const tools: [Destination, string][] = [
    ['simulate', 'Simulate'],
    ['benchmark', 'Benchmark'],
    ['evidence', 'Evidence'],
    ['import', 'Import codebase'],
  ];
  return (
    <footer className="bg-graphite-1000 px-6 pt-4 pb-12 text-sm leading-[1.43] [font-family:Arial,Helvetica,sans-serif]">
      <div className="mx-auto grid max-w-[1176px] gap-10 border-t border-graphite-900 pt-10 sm:grid-cols-3">
        <div className="space-y-3">
          <p className="text-graphite-300">Tools</p>
          {tools.map(([key, label]) => (
            <button
              key={key}
              type="button"
              className="block text-graphite-200 hover:text-white"
              onClick={() => {
                onNavigate(key);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="space-y-3">
          <p className="text-graphite-300">Project</p>
          <p className="text-graphite-200">INNOVEDAM 2026 · Track PS-04</p>
          <p className="text-graphite-200">Before It Breaks: change-impact analysis</p>
        </div>
        <div className="space-y-3">
          <p className="text-graphite-300">Scope</p>
          <p className="text-graphite-200">Simulated risk exposure, not outage prediction</p>
          <p className="text-graphite-200">Synthetic, fictional data only</p>
        </div>
      </div>
    </footer>
  );
}
