import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Error inesperado al iniciar la interfaz',
    };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#07090E] text-slate-100 flex flex-col items-center justify-center p-6 text-center">
          <h1 className="text-xl font-bold mb-2">SDR-Diablo Beta · Error de carga</h1>
          <p className="text-sm text-slate-300 max-w-md mb-4">
            {this.state.errorMessage}
          </p>
          <button
            type="button"
            onClick={() => {
              try {
                localStorage.removeItem('espectrosdr_ui_v2');
                localStorage.removeItem('espectrosdr_bookmarks_v2');
              } catch {
                // Ignore
              }
              window.location.reload();
            }}
            className="px-4 py-2 rounded-lg bg-cyan-600 text-white text-sm font-semibold hover:bg-cyan-500"
          >
            Restablecer configuración y recargar
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>,
);
