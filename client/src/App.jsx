import { useState } from 'react';
import { BrowserRouter, Routes, Route, useNavigate } from 'react-router-dom';
import ErrorBoundary from './components/ErrorBoundary';
import Nav from './components/Nav/Nav';
import Onboarding from './components/Onboarding/Onboarding';
import Dashboard from './pages/Dashboard';
import History from './pages/History';
import Settings from './pages/Settings';
import Connect from './pages/Connect';
import Tracking from './pages/Tracking';

function AppContent() {
  const [showOnboarding, setShowOnboarding] = useState(
    () => !localStorage.getItem('vela-onboarded')
  );
  const navigate = useNavigate();

  return (
    <>
      <a href="#main-content" className="skip-link">Skip to main content</a>
      <Nav />
      <main id="main-content">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/tracking" element={<Tracking />} />
          <Route path="/history" element={<History />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/connect" element={<Connect />} />
        </Routes>
      </main>
      {showOnboarding && (
        <Onboarding onComplete={() => {
          setShowOnboarding(false);
          navigate('/');
        }} />
      )}
    </>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AppContent />
      </BrowserRouter>
    </ErrorBoundary>
  );
}

export default App;
