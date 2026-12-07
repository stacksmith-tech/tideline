import { Waves } from 'lucide-react';
import { SAMPLE_PERSONAS, getSamplePersona } from './data/samples';

export function App() {
  const alex = getSamplePersona('alex');

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 flex items-center justify-center p-6">
      <div className="max-w-lg w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 shadow-sm">
        <div className="flex items-center gap-3 mb-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-600 text-white">
            <Waves className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">TideLine</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Local-First Cash-Flow Simulator
            </p>
          </div>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-4">
          Scaffold initialized with {SAMPLE_PERSONAS.length} sample personas and{' '}
          <span className="font-mono tabular-nums font-medium">
            {alex.transactions.length}
          </span>{' '}
          sample transactions ready for the engine, storage, and UI modules.
        </p>
      </div>
    </main>
  );
}

export default App;
