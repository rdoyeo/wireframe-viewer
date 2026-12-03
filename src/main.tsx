import { useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Viewer } from './Viewer';
import { findJunctions, parseSegments, sampleSegments } from './wireframe';
import './styles.css';

function App() {
  const [model, setModel] = useState({ name: 'Stepped block sample', segments: sampleSegments });
  const [error, setError] = useState('');
  const latestLoad = useRef(0);
  const junctions = useMemo(() => findJunctions(model.segments), [model.segments]);
  const showComponent = new Set(model.segments.map(segment => segment.component)).size > 1;

  async function openFile(file: File) {
    const request = ++latestLoad.current;
    setError('');
    try {
      const segments = parseSegments(await file.text());
      if (request === latestLoad.current) setModel({ name: file.name, segments });
    } catch (failure) {
      if (request === latestLoad.current) {
        setError(failure instanceof Error ? failure.message : 'Could not read this CSV.');
      }
    }
  }

  const coordinate = new Intl.NumberFormat('en-US', {
    maximumSignificantDigits: 6, useGrouping: false,
  });

  return (
    <main>
      <header>
        <h1>Wireframe viewer</h1>
        <label className="upload">
          Open CSV
          <input type="file" accept=".csv,text/csv" onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void openFile(file);
          }} />
        </label>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="workspace">
        <div className="model">
          <div className="model-header">
            <h2>{model.name}</h2>
            <span>{model.segments.length} segments</span>
          </div>
          <Viewer segments={model.segments} junctions={junctions} />
        </div>
        <aside aria-label="Intersection coordinates">
          <div className="panel-header">
            <h2>Intersections</h2><span>{junctions.length}</span>
          </div>
          <div className="table-scroll">
            {junctions.length === 0 ? <p className="empty">No intersections found.</p> : (
              <table>
                <thead>
                  <tr><th>ID</th>{showComponent && <th>Component</th>}<th>X</th><th>Y</th><th>Z</th></tr>
                </thead>
                <tbody>
                  {junctions.map(({ component, position }, index) => (
                    <tr key={index}>
                      <th scope="row">J{index + 1}</th>
                      {showComponent && <td>{component}</td>}
                      {position.toArray().map((value, axis) => <td key={axis}>{coordinate.format(value)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
