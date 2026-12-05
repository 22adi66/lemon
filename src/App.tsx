import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { UnifiedApp } from './pages/UnifiedApp';
import { DemoStage } from './pages/DemoStage';
import { CitizenApp } from './pages/CitizenApp';
import { DriverApp } from './pages/DriverApp';
import { HospitalApp } from './pages/HospitalApp';

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<UnifiedApp />} />
        <Route path="/demo" element={<DemoStage />} />
        <Route path="/citizen" element={<CitizenApp />} />
        <Route path="/driver" element={<DriverApp />} />
        <Route path="/hospital" element={<HospitalApp />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
};

export default App;
