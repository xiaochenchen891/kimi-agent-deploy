import { Routes, Route } from 'react-router-dom'
import Home from './pages/Home'
import CITICFutures from './pages/CITICFutures'
import Login from './pages/Login'
import NotFound from './pages/NotFound'
import Share from './pages/Share'
import Backtest from './pages/Backtest'
import TomorrowSetups from './pages/TomorrowSetups'
import { AuthGuard } from './components/AuthGuard'

function ProtectedHome() {
  return (
    <AuthGuard>
      <Home />
    </AuthGuard>
  )
}

function ProtectedCITICFutures() {
  return (
    <AuthGuard>
      <CITICFutures />
    </AuthGuard>
  )
}

function ProtectedBacktest() {
  return (
    <AuthGuard>
      <Backtest />
    </AuthGuard>
  )
}

function ProtectedTomorrowSetups() {
  return (
    <AuthGuard>
      <TomorrowSetups />
    </AuthGuard>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<ProtectedHome />} />
      <Route path="/citic-futures" element={<ProtectedCITICFutures />} />
      <Route path="/backtest" element={<ProtectedBacktest />} />
      <Route path="/tomorrow" element={<ProtectedTomorrowSetups />} />
      <Route path="/login" element={<Login />} />
      <Route path="/s/:token" element={<Share />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}
