import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import AppShell from './components/AppShell';
import PrivateRoute from './components/PrivateRoute';
import Login from './pages/Login';
import Onboarding from './pages/Onboarding';
import Today from './pages/Today';
import Focus from './pages/Focus';
import Habits from './pages/Habits';
import Insights from './pages/Insights';
import ForYou from './pages/ForYou';
import Archive from './pages/Archive';
import { ThemeProvider } from './context/ThemeContext';
import './App.css';

const toastStyle = {
  background: 'var(--bg)',
  color: 'var(--ink)',
  border: '1px solid var(--line)',
  boxShadow: 'var(--pop)'
};

function App() {
  return (
    <ThemeProvider>
      <Router>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/onboarding" element={<PrivateRoute><Onboarding /></PrivateRoute>} />
          <Route element={<PrivateRoute><AppShell /></PrivateRoute>}>
            <Route path="/dashboard" element={<Today />} />
            <Route path="/focus" element={<Focus />} />
            <Route path="/habits" element={<Habits />} />
            <Route path="/insights" element={<Insights />} />
            <Route path="/for-you" element={<ForYou />} />
            <Route path="/archive" element={<Archive />} />
          </Route>
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </Router>
      <Toaster position="bottom-center" toastOptions={{ style: toastStyle, duration: 4000 }} containerStyle={{ bottom: 72 }} />
    </ThemeProvider>
  );
}

export default App;
