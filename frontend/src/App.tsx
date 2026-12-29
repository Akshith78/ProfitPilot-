import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  Area, AreaChart, CartesianGrid, Cell, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import {
  ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, BarChart3, Bell, Boxes,
  Apple, Check, CircleDollarSign, Download, LayoutDashboard,
  LogOut, Menu, Package, Plus, Search, Settings, ShieldCheck, Sparkles,
  Trash2, Users, WalletCards, X,
} from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { SwappingText } from '@animate-ui/react/primitives/texts/swapping'
import {
  TypingText,
  TypingTextCursor,
} from '@animate-ui/react/primitives/texts/typing'
import { FireworksBackground } from './components/animate-ui/backgrounds/fireworks'
import { HexagonBackground } from './components/animate-ui/backgrounds/hexagon'
import CurrencyWind from './components/CurrencyWind'
import './dashboard.css'
import './login.css'

const ServicesPage = lazy(() => import('./ServicesPage'))

type Sale = { id: string; recordId?: string; customer: string; product: string; quantity: number; amount: number; status: 'Paid' | 'Pending' | 'Overdue' | 'Refunded'; date: string }
type Expense = { id: string; category: string; description: string; amount: number; date: string }
type Product = { id: string; name: string; sku: string; price: number; cost: number; stock: number; reorder: number }
type Employee = { id: string; name: string; email: string; role: string; sales: number }
type Workspace = { sales: Sale[]; expenses: Expense[]; products: Product[]; employees: Employee[]; company: string; currency: string; notifications: boolean; isDemo: boolean }
type Field = { name: string; label: string; type?: string; options?: string[]; required?: boolean; min?: string; step?: string }
type OAuthProvider = 'google' | 'apple'
type AuthWorkspace = { id: string; name: string; businessType: string | null; industry: string | null; businessSize: string | null; currency: string; role: string; isDemo?: boolean }
type AuthSession = {
  user: { id: string; email: string; name: string; imageUrl: string | null; createdAt: string }
  workspaces: AuthWorkspace[]
  activeWorkspace: AuthWorkspace | null
  needsOnboarding: boolean
  csrfToken: string
}
type WorkspaceForm = { name: string; businessType: string; industry: string; businessSize: string; currency: string }
type DashboardResponse = {
  workspace: { id: string; name: string; currency: string; isDemo?: boolean }
  sales: Array<{ id: string; transactionId: string; customer: string; products: string[]; status: string; paymentStatus: string; total: number; quantity: number; soldAt: string }>
  expenses: Array<{ id: string; category: string; description: string; amount: number; incurredAt: string }>
  products: Array<{ id: string; name: string; sku: string; purchasePrice: number; sellingPrice: number; stockQuantity: number; reorderLevel: number }>
  employees: Employee[]
}

const nav = [
  { name: 'Overview', icon: LayoutDashboard, group: 'Overview' },
  { name: 'Sales', icon: BarChart3, group: 'Commerce' },
  { name: 'Inventory', icon: Package, group: 'Commerce' },
  { name: 'Finance', icon: WalletCards, group: 'Workspace' },
  { name: 'Employees', icon: Users, group: 'Workspace' },
  { name: 'AI Assistant', icon: Sparkles, group: 'Workspace' },
]
const money = (value: number, currency = 'USD') => new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(value)
const getOAuthErrorMessage = (code: string, provider: string | null) => {
  const providerName = provider === 'apple' ? 'Apple' : 'Google'
  if (code === 'account_conflict') return `This ${providerName} identity is already linked to a different account.`
  if (code === 'not_allowed') return `This ${providerName} email is not on ProfitPilot's approved access list.`
  if (code === 'account_setup_failed') return `${providerName} verified your account, but ProfitPilot could not save it. The server database may be unavailable or need migrations.`
  if (code === 'access_denied') return `${providerName} sign-in was cancelled.`
  return `${providerName} sign-in could not be completed. Please try again.`
}

function emptyWorkspace(company: string, currency: string): Workspace {
  return { sales: [], expenses: [], products: [], employees: [], company, currency, notifications: true, isDemo: false }
}

function toWorkspace(data: DashboardResponse): Workspace {
  const paymentStatus: Record<string, Sale['status']> = {
    PAID: 'Paid',
    PENDING: 'Pending',
    PARTIAL: 'Pending',
    OVERDUE: 'Overdue',
    REFUNDED: 'Refunded',
  }
  return {
    company: data.workspace.name,
    currency: data.workspace.currency,
    notifications: true,
    isDemo: data.workspace.isDemo ?? false,
    sales: data.sales.map((sale) => ({
      id: sale.transactionId,
      recordId: sale.id,
      customer: sale.customer,
      product: sale.products.join(', ') || 'Sale',
      quantity: sale.quantity,
      amount: sale.total,
      status: paymentStatus[sale.paymentStatus] ?? 'Pending',
      date: sale.soldAt.slice(0, 10),
    })),
    expenses: data.expenses.map((expense) => ({
      id: expense.id,
      category: expense.category,
      description: expense.description,
      amount: expense.amount,
      date: expense.incurredAt.slice(0, 10),
    })),
    products: data.products.map((product) => ({
      id: product.id,
      name: product.name,
      sku: product.sku,
      price: product.sellingPrice,
      cost: product.purchasePrice,
      stock: product.stockQuantity,
      reorder: product.reorderLevel,
    })),
    employees: data.employees,
  }
}

function App() {
  const location = useLocation()
  const navigate = useNavigate()
  const [page, setPage] = useState<'landing' | 'login' | 'onboarding' | 'app'>(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.has('oauth') || params.has('oauth_error')) return 'login'
    return 'landing'
  })
  const [monthAnchor] = useState(() => new Date())
  const [workspace, setWorkspace] = useState<Workspace>(emptyWorkspace('', 'USD'))
  const [authSession, setAuthSession] = useState<AuthSession | null>(null)
  const [sessionLoading, setSessionLoading] = useState(true)
  const [transitionMessage, setTransitionMessage] = useState({
    title: 'Getting things ready.',
    description: 'Checking your account and workspace...',
  })
  const [active, setActive] = useState('Overview')
  const [search, setSearch] = useState('')
  const [notice, setNotice] = useState('')
  const [modal, setModal] = useState<{ title: string; fields: Field[]; save: (values: Record<string, string>) => void } | null>(null)
  const [question, setQuestion] = useState('')
  const [answers, setAnswers] = useState<Array<{ question: string; answer: string }>>([])
  const [settings, setSettings] = useState({ company: workspace.company, currency: workspace.currency, notifications: workspace.notifications })
  const [workspaceError, setWorkspaceError] = useState('')
  const [mobileNav, setMobileNav] = useState(false)
  const [oauthError, setOAuthError] = useState(() => {
    const params = new URLSearchParams(window.location.search)
    const code = params.get('oauth_error')
    return code ? getOAuthErrorMessage(code, params.get('provider')) : ''
  })
  const oauthCallbackHandled = useRef(false)

  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice(''), 2800)
    return () => window.clearTimeout(timeout)
  }, [notice])
  useEffect(() => {
    if (oauthCallbackHandled.current) return
    oauthCallbackHandled.current = true
    const params = new URLSearchParams(location.search)
    const oauthStatus = params.get('oauth')
    const oauthFailure = params.get('oauth_error')
    let welcomeStartedAt: number | null = null
    if (oauthStatus || oauthFailure) navigate('/', { replace: true })
    fetch('/api/auth/session', { credentials: 'include' })
      .then(async (response) => {
        const result = await response.json() as AuthSession & { error?: unknown }
        if (!response.ok) {
          if (oauthStatus === 'success') {
            throw new Error(typeof result.error === 'string' ? result.error : 'Sign-in session could not be verified.')
          }
          setPage(oauthFailure ? 'login' : 'landing')
          return
        }

        setAuthSession(result)
        setOAuthError('')
        welcomeStartedAt = Date.now()
        setTransitionMessage(result.activeWorkspace
          ? { title: `Welcome back, ${result.user.name}!`, description: 'Your workspace is ready.' }
          : { title: `Welcome, ${result.user.name}!`, description: 'Let’s set up your business workspace.' })
        if (result.activeWorkspace) {
          setWorkspace(emptyWorkspace(result.activeWorkspace.name, result.activeWorkspace.currency))
          setSettings({ company: result.activeWorkspace.name, currency: result.activeWorkspace.currency, notifications: true })
          setPage('app')
        } else {
          setWorkspace(emptyWorkspace('', 'USD'))
          setPage('onboarding')
        }

        if (result.activeWorkspace) {
          try {
            const dashboardResponse = await fetch('/api/dashboard', { credentials: 'include' })
            const dashboard = await dashboardResponse.json() as DashboardResponse & { error?: unknown }
            if (!dashboardResponse.ok) {
              throw new Error(typeof dashboard.error === 'string' ? dashboard.error : 'Workspace data could not be loaded.')
            }
            setWorkspace(toWorkspace(dashboard))
          } catch (error) {
            setNotice(error instanceof Error ? error.message : 'Workspace data could not be loaded.')
          }
        }
      })
      .catch((error: unknown) => {
        setOAuthError(error instanceof Error ? error.message : 'Your session could not be loaded.')
        setPage(oauthStatus === 'success' || oauthFailure ? 'login' : 'landing')
      })
      .finally(() => {
        const remainingWelcomeTime = welcomeStartedAt === null
          ? 0
          : Math.max(0, 1100 - (Date.now() - welcomeStartedAt))
        window.setTimeout(() => setSessionLoading(false), remainingWelcomeTime)
      })
  }, [location.search, navigate])

  const totals = useMemo(() => {
    const revenue = workspace.sales.filter((sale) => sale.status !== 'Refunded').reduce((sum, sale) => sum + sale.amount, 0)
    const expenses = workspace.expenses.reduce((sum, expense) => sum + expense.amount, 0)
    const cogs = workspace.sales.filter((sale) => sale.status !== 'Refunded').reduce((sum, sale) => {
      const product = workspace.products.find((item) => item.name === sale.product)
      return sum + (product?.cost ?? 0) * sale.quantity
    }, 0)
    const gross = revenue - cogs
    const net = gross - expenses
    return { revenue, expenses, gross, net, margin: revenue ? (net / revenue) * 100 : 0, outstanding: workspace.sales.filter((sale) => sale.status === 'Pending' || sale.status === 'Overdue').reduce((sum, sale) => sum + sale.amount, 0) }
  }, [workspace])

  const monthlyTrend = useMemo(() => {
    const months = Array.from({ length: 6 }, (_, index) => new Date(monthAnchor.getFullYear(), monthAnchor.getMonth() - 5 + index, 1))
    return months.map((month) => {
      const monthKey = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`
      const inMonth = (date: string) => date.slice(0, 7) === monthKey
      return {
        name: new Intl.DateTimeFormat('en-US', { month: 'short' }).format(month),
        revenue: workspace.sales
          .filter((sale) => sale.status !== 'Refunded' && inMonth(sale.date))
          .reduce((sum, sale) => sum + sale.amount, 0),
        expenses: workspace.expenses
          .filter((expense) => inMonth(expense.date))
          .reduce((sum, expense) => sum + expense.amount, 0),
      }
    })
  }, [workspace, monthAnchor])

  const matchingSales = workspace.sales.filter((row) => `${row.id} ${row.customer} ${row.product} ${row.status}`.toLowerCase().includes(search.toLowerCase()))
  const matchingProducts = workspace.products.filter((row) => `${row.name} ${row.sku}`.toLowerCase().includes(search.toLowerCase()))
  const matchingExpenses = workspace.expenses.filter((row) => `${row.category} ${row.description}`.toLowerCase().includes(search.toLowerCase()))

  function openModal(title: string, fields: Field[], save: (values: Record<string, string>) => void) {
    setModal({ title, fields, save })
  }
  async function createWorkspace(form: WorkspaceForm) {
    if (!authSession) return
    setWorkspaceError('')
    try {
      const response = await fetch('/api/auth/workspace', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': authSession.csrfToken },
        body: JSON.stringify(form),
      })
      const result = await response.json() as { workspace?: AuthWorkspace; error?: unknown }
      if (!response.ok || !result.workspace) {
        throw new Error(typeof result.error === 'string' ? result.error : 'Workspace setup could not be completed.')
      }
      setAuthSession((current) => current ? {
        ...current,
        workspaces: [...current.workspaces, result.workspace!],
        activeWorkspace: result.workspace!,
        needsOnboarding: false,
      } : current)
      setWorkspace(emptyWorkspace(result.workspace.name, result.workspace.currency))
      setSettings({ company: result.workspace.name, currency: result.workspace.currency, notifications: true })
      setPage('app')
    } catch (error) {
      setWorkspaceError(error instanceof Error ? error.message : 'Workspace setup could not be completed.')
    }
  }
  async function logout() {
    if (!authSession) {
      setPage('landing')
      return
    }
    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-CSRF-Token': authSession.csrfToken },
      })
      if (!response.ok) {
        const result = await response.json() as { error?: unknown }
        throw new Error(typeof result.error === 'string' ? result.error : 'Sign out could not be completed.')
      }
      setAuthSession(null)
      setWorkspace(emptyWorkspace('', 'USD'))
      setPage('landing')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Sign out could not be completed.')
    }
  }
  async function saveWorkspaceSettings() {
    if (!authSession) return
    if (authSession.activeWorkspace?.isDemo) {
      setNotice('The sample workspace is read-only.')
      return
    }
    try {
      const response = await fetch('/api/workspace', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': authSession.csrfToken },
        body: JSON.stringify({ name: settings.company, currency: settings.currency }),
      })
      const result = await response.json() as { workspace?: { name: string; currency: string }; error?: unknown }
      if (!response.ok || !result.workspace) {
        throw new Error(typeof result.error === 'string' ? result.error : 'Workspace settings could not be saved.')
      }
      setWorkspace((current) => ({
        ...current,
        company: result.workspace!.name,
        currency: result.workspace!.currency,
        notifications: settings.notifications,
      }))
      setAuthSession((current) => current ? {
        ...current,
        activeWorkspace: current.activeWorkspace
          ? { ...current.activeWorkspace, ...result.workspace }
          : current.activeWorkspace,
      } : current)
      setNotice('Workspace settings saved.')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Workspace settings could not be saved.')
    }
  }
  async function saveWorkspaceRecord(
    path: string,
    method: 'POST' | 'PATCH' | 'DELETE',
    body?: Record<string, string | number>,
  ) {
    if (!authSession) throw new Error('Sign in to modify this workspace.')
    if (authSession.activeWorkspace?.isDemo) throw new Error('The sample workspace is read-only.')
    const response = await fetch(`/api/workspace/${path}`, {
      method,
      credentials: 'include',
      headers: {
        'X-CSRF-Token': authSession.csrfToken,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    if (!response.ok) {
      const result = await response.json() as { error?: unknown }
      throw new Error(typeof result.error === 'string' ? result.error : 'Workspace data could not be changed.')
    }

    const dashboardResponse = await fetch('/api/dashboard', { credentials: 'include' })
    const dashboard = await dashboardResponse.json() as DashboardResponse & { error?: unknown }
    if (!dashboardResponse.ok) {
      throw new Error(typeof dashboard.error === 'string' ? dashboard.error : 'Workspace data could not be refreshed.')
    }
    setWorkspace(toWorkspace(dashboard))
  }
  function runWorkspaceMutation(
    path: string,
    method: 'PATCH' | 'DELETE',
    body: Record<string, string | number> | undefined,
    successMessage: string,
  ) {
    void saveWorkspaceRecord(path, method, body)
      .then(() => setNotice(successMessage))
      .catch((error: unknown) => setNotice(error instanceof Error ? error.message : 'Workspace data could not be changed.'))
  }
  function changeSaleStatus(sale: Sale, status: Sale['status']) {
    if (!sale.recordId) return setNotice('This sale cannot be updated.')
    runWorkspaceMutation(`sales/${encodeURIComponent(sale.recordId)}`, 'PATCH', { paymentStatus: status }, 'Sale status updated.')
  }
  function deleteWorkspaceRecord(resource: 'sales' | 'expenses' | 'products' | 'employees', id: string) {
    const pathId = resource === 'sales'
      ? workspace.sales.find((sale) => sale.id === id)?.recordId
      : id
    if (!pathId) return setNotice('This record cannot be removed.')
    runWorkspaceMutation(`${resource}/${encodeURIComponent(pathId)}`, 'DELETE', undefined, 'Record removed.')
  }
  function changeStock(product: Product, delta: -1 | 1) {
    runWorkspaceMutation(
      `products/${encodeURIComponent(product.id)}/stock`,
      'PATCH',
      { delta },
      'Inventory updated.',
    )
  }
  function exportCsv(filename: string, rows: Array<Record<string, string | number>>) {
    if (!rows.length) return setNotice('There is no data to export.')
    const headers = Object.keys(rows[0])
    const csv = [headers.join(','), ...rows.map((row) => headers.map((header) => `"${String(row[header]).replaceAll('"', '""')}"`).join(','))].join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.click()
    URL.revokeObjectURL(url)
    setNotice('CSV report downloaded.')
  }

  async function addSale(values: Record<string, string>) {
    try {
      await saveWorkspaceRecord('sales', 'POST', {
        customer: values.customer,
        product: values.product,
        quantity: Number(values.quantity),
        total: Number(values.amount),
        paymentStatus: values.status,
      })
      setModal(null)
      setNotice('Sale added.')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Sale could not be added.')
    }
  }
  async function addExpense(values: Record<string, string>) {
    try {
      await saveWorkspaceRecord('expenses', 'POST', {
        category: values.category,
        description: values.description,
        amount: Number(values.amount),
        ...(values.date ? { incurredAt: `${values.date}T00:00:00.000Z` } : {}),
      })
      setModal(null)
      setNotice('Expense recorded.')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Expense could not be recorded.')
    }
  }
  async function addProduct(values: Record<string, string>) {
    try {
      await saveWorkspaceRecord('products', 'POST', {
        name: values.name,
        sku: values.sku,
        sellingPrice: Number(values.price),
        purchasePrice: Number(values.cost),
        stockQuantity: Number(values.stock),
        reorderLevel: Number(values.reorder),
      })
      setModal(null)
      setNotice('Product added to inventory.')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Product could not be added.')
    }
  }
  async function addEmployee(values: Record<string, string>) {
    try {
      await saveWorkspaceRecord('employees', 'POST', {
        name: values.name,
        email: values.email,
        department: values.role,
      })
      setModal(null)
      setNotice('Employee added.')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Employee could not be added.')
    }
  }
  function askAssistant() {
    const text = question.trim()
    if (!text) return
    const lower = text.toLowerCase()
    let answer = `Based on the workspace records available in this session, revenue is ${money(totals.revenue, workspace.currency)}, recorded expenses are ${money(totals.expenses, workspace.currency)}, and net profit is ${money(totals.net, workspace.currency)}.`
    if (lower.includes('expense') || lower.includes('cost')) {
      const byCategory = workspace.expenses.reduce<Record<string, number>>((acc, item) => ({ ...acc, [item.category]: (acc[item.category] || 0) + item.amount }), {})
      const top = Object.entries(byCategory).sort((a, b) => b[1] - a[1])[0]
      answer = top ? `${top[0]} is the largest recorded expense category at ${money(top[1], workspace.currency)}. Total recorded expenses are ${money(totals.expenses, workspace.currency)}.` : 'There are no expense records yet.'
    } else if (lower.includes('inventory') || lower.includes('stock')) {
      const low = workspace.products.filter((product) => product.stock <= product.reorder)
      answer = low.length ? ` ${low.map((product) => `${product.name} (${product.stock} in stock; reorder point ${product.reorder})`).join(', ')} ${low.length === 1 ? 'is' : 'are'} at or below its reorder point.` : 'No products are currently at or below their reorder point.'
    } else if (lower.includes('employee') || lower.includes('team')) {
      const leader = [...workspace.employees].sort((a, b) => b.sales - a.sales)[0]
      answer = leader ? `${leader.name} leads the tracked team sales with ${money(leader.sales, workspace.currency)}. This uses the employee sales values currently stored in the workspace.` : 'There are no employee records yet.'
    } else if (lower.includes('profit') || lower.includes('margin')) {
      answer = `Based on current workspace records, net profit is ${money(totals.net, workspace.currency)} and the calculated net margin is ${totals.margin.toFixed(1)}%. This estimate subtracts current inventory cost valuation and recorded expenses; it is not accounting advice.`
    }
    setAnswers((current) => [...current, { question: text, answer }])
    setQuestion('')
  }

  if (location.pathname === '/services' || location.pathname === '/services.html') {
    return (
      <Suspense fallback={<div className="min-h-screen bg-white" />}>
        <ServicesPage onLogin={() => { setPage('login'); navigate('/') }} />
      </Suspense>
    )
  }
  if (location.pathname === '/founder') {
    return (
      <div className="fixed inset-0 bg-[#050505]">
        <iframe
          className="absolute inset-0 h-full w-full border-0"
          src="/founder-particle-portrait.html?v=6"
          title="Akshith's interactive 3D particle portrait"
        />
        <nav aria-label="Site navigation" className="absolute right-4 top-4 z-10 flex items-center gap-2 rounded-full border border-white/15 bg-[#080808]/85 p-1.5 text-sm text-white shadow-lg backdrop-blur-md">
          <button
            onClick={() => { setPage('landing'); navigate('/') }}
            className="flex items-center gap-1.5 rounded-full px-3 py-2 transition hover:bg-white/10"
          >
            <ArrowLeft size={15} /> Home
          </button>
          <Link to="/services" className="rounded-full px-3 py-2 transition hover:bg-white/10">
            Services
          </Link>
          <button
            onClick={() => { setPage('login'); navigate('/') }}
            className="rounded-full bg-white px-4 py-2 font-medium text-black transition hover:bg-gray-200"
          >
            Log in
          </button>
        </nav>
      </div>
    )
  }
  if (sessionLoading) return <LoginTransition title={transitionMessage.title} description={transitionMessage.description} />
  if (page === 'landing') return <Landing onLogin={() => setPage('login')} onDemo={() => setPage('login')} />
  if (page === 'login') return <Login onBack={() => setPage('landing')} oauthError={oauthError} onOAuthError={setOAuthError} />
  if (page === 'onboarding' && authSession) {
    return <Onboarding userName={authSession.user.name} onSubmit={createWorkspace} error={workspaceError} />
  }

  const metricCards = [
    { label: 'Total revenue', value: money(totals.revenue, workspace.currency), change: '+12.5%', positive: true, icon: ArrowUpRight },
    { label: 'Operating expenses', value: money(totals.expenses, workspace.currency), change: '+4.2%', positive: false, icon: ArrowDownRight },
    { label: 'Gross profit', value: money(totals.gross, workspace.currency), change: '+18.1%', positive: true, icon: ArrowUpRight },
    { label: 'Net profit', value: money(totals.net, workspace.currency), change: `${totals.margin.toFixed(1)}% margin`, positive: totals.net >= 0, icon: ArrowUpRight },
  ]

  return (
    <div className="pp-dashboard min-h-screen bg-[#080d18] text-slate-100">
      {mobileNav && <button aria-label="Close menu backdrop" onClick={() => setMobileNav(false)} className="fixed inset-0 z-30 bg-black/60 lg:hidden" />}
      <aside className={`fixed left-0 top-0 z-40 flex h-screen w-[240px] flex-col border-r border-slate-800/70 bg-[#0b111d] px-4 py-5 transition-transform ${mobileNav ? 'translate-x-0' : '-translate-x-full'} lg:translate-x-0`}>
        <div className="mb-8 flex items-center justify-between px-2">
          <div className="flex items-center gap-3"><div className="grid h-9 w-9 place-items-center rounded-xl bg-blue-500 shadow-lg shadow-blue-500/20"><CircleDollarSign size={20} /></div><div className="font-semibold tracking-tight">ProfitPilot <span className="text-blue-400">AI</span></div></div>
          <button onClick={() => setMobileNav(false)} className="lg:hidden text-slate-400"><X size={18}/></button>
        </div>
        {['Overview', 'Commerce', 'Workspace'].map((group) => <div key={group} className={group === 'Overview' ? '' : 'mt-6'}>
          <div className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[.18em] text-slate-600">{group}</div>
          <nav className="space-y-1">
            {nav.filter((item) => item.group === group).map(({ name, icon: Icon }) => <button key={name} onClick={() => { setActive(name); setMobileNav(false) }} className={`flex h-11 w-full items-center gap-3 rounded-lg px-3 text-sm transition ${active === name ? 'bg-blue-500/10 text-blue-400' : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'}`}><Icon size={18}/>{name}</button>)}
          </nav>
        </div>)}
        <div className="mt-7 mb-3 px-3 text-[10px] font-bold uppercase tracking-[.18em] text-slate-600">Manage</div>
        <button onClick={() => { setActive('Settings'); setMobileNav(false) }} className={`flex h-11 w-full items-center gap-3 rounded-lg px-3 text-sm ${active === 'Settings' ? 'bg-blue-500/10 text-blue-400' : 'text-slate-400 hover:bg-slate-800/50'}`}><Settings size={18}/>Settings</button>
        <div className="mt-auto">
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-blue-400/15 bg-blue-400/[.05] p-3 text-xs text-blue-200"><ShieldCheck size={15}/><span>{workspace.isDemo ? 'Shared demo · read-only sample data' : 'Private workspace · saved to your account'}</span></div>
          <div className="flex items-center gap-3 rounded-xl border border-slate-800 p-3">
            {authSession?.user.imageUrl
              ? <img src={authSession.user.imageUrl} alt="" className="h-9 w-9 rounded-full object-cover"/>
              : <div className="grid h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-violet-400 to-blue-500 text-xs font-bold">{authSession?.user.name.slice(0, 2).toUpperCase()}</div>}
            <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{authSession?.user.name}</div><div className="truncate text-xs text-slate-500">{authSession?.user.email}</div></div>
            <button title="Sign out" onClick={() => void logout()} className="text-slate-500 hover:text-white"><LogOut size={16}/></button>
          </div>
        </div>
      </aside>
      <main className="min-h-screen lg:ml-[240px]">
        <header className="sticky top-0 z-20 flex h-[72px] items-center justify-between border-b border-slate-800/70 bg-[#080d18]/95 px-4 backdrop-blur sm:px-7">
          <div className="flex items-center gap-3"><button onClick={() => setMobileNav(true)} className="text-slate-400 lg:hidden"><Menu size={20}/></button><div><div className="mb-1 text-xs text-slate-500">{workspace.company} / {active}</div><h1 className="text-lg font-semibold">{active}</h1></div></div>
          <div className="flex items-center gap-2 sm:gap-3"><span className="hidden rounded-full border border-blue-400/20 bg-blue-400/10 px-2.5 py-1 text-[10px] font-semibold text-blue-300 sm:inline-flex">{workspace.isDemo ? 'SHARED DEMO' : 'PRIVATE WORKSPACE'}</span>
            <div className="relative hidden md:block"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"/><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search this module" className="h-9 w-48 rounded-lg border border-slate-800 bg-[#0d1422] pl-9 pr-3 text-xs outline-none focus:border-blue-500/60"/></div>
            <button onClick={() => setNotice(workspace.notifications ? 'You are all caught up.' : 'Notifications are disabled in settings.')} className="grid h-9 w-9 place-items-center rounded-lg border border-slate-800 text-slate-400 hover:text-white"><Bell size={16}/></button>
          </div>
        </header>
        <div className="mx-auto max-w-[1500px] p-4 sm:p-7">
          {workspace.isDemo && <div className="mb-5 rounded-xl border border-amber-400/20 bg-amber-400/[.06] px-4 py-3 text-sm text-amber-200">You are viewing a shared sample workspace. Its data is fictional and changes are disabled.</div>}
          {active === 'Overview' && <section>
            <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-2xl font-semibold">Business overview</h2><p className="mt-1 text-sm text-slate-500">{workspace.isDemo ? 'A fictional sample of business activity.' : 'A view of the records in your private workspace.'}</p></div><button onClick={() => exportCsv('profitpilot-sales.csv', workspace.sales.map(({ id, customer, product, quantity, amount, status, date }) => ({ id, customer, product, quantity, amount, status, date })))} className="flex h-9 items-center gap-2 rounded-lg border border-slate-800 px-3 text-xs text-slate-300 hover:bg-slate-800"><Download size={15}/>Export sales</button></div>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{metricCards.map((card) => <MetricCard key={card.label} {...card} currency={workspace.currency}/>)}</div>
            <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[1.55fr_.75fr]">
              <Panel title="Revenue vs expenses" subtitle="Recent monthly records"><div className="h-[270px]"><ResponsiveContainer width="100%" height="100%"><AreaChart data={monthlyTrend} margin={{left:-20,right:5}}><defs><linearGradient id="revenue" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#f26a3d" stopOpacity={.22}/><stop offset="100%" stopColor="#f26a3d" stopOpacity={0}/></linearGradient></defs><CartesianGrid stroke="#e9edf2" strokeDasharray="4 4" vertical={false}/><XAxis dataKey="name" stroke="#98a1ad" tickLine={false} axisLine={false}/><YAxis stroke="#98a1ad" tickLine={false} axisLine={false} tickFormatter={(value) => `${value/1000}k`}/><Tooltip contentStyle={{background:'#fff',color:'#263244',border:'1px solid #e5e9ef',borderRadius:10}}/><Area type="monotone" dataKey="revenue" name="Revenue" stroke="#f26a3d" strokeWidth={2.5} fill="url(#revenue)"/><Area type="monotone" dataKey="expenses" name="Expenses" stroke="#159a91" strokeWidth={2} fill="transparent"/></AreaChart></ResponsiveContainer></div></Panel>
              <Panel title="Expense mix" subtitle="Based on recorded costs"><div className="relative h-[190px]"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={Object.entries(workspace.expenses.reduce<Record<string,number>>((acc,item)=>({...acc,[item.category]:(acc[item.category]||0)+item.amount}),{})).map(([name,value])=>({name,value}))} dataKey="value" innerRadius={55} outerRadius={76} paddingAngle={3}>{workspace.expenses.slice(0,5).map((_,index)=><Cell key={index} fill={['#f26a3d','#159a91','#6187d8','#e6b24a','#a7b0bd'][index]}/>)}</Pie><Tooltip contentStyle={{background:'#fff',color:'#263244',border:'1px solid #e5e9ef',borderRadius:10}}/></PieChart></ResponsiveContainer><div className="pointer-events-none absolute inset-0 grid place-items-center text-center"><div><div className="font-semibold">{money(totals.expenses,workspace.currency)}</div><div className="text-[10px] text-slate-500">EXPENSES</div></div></div></div><div className="space-y-2">{Object.entries(workspace.expenses.reduce<Record<string,number>>((acc,item)=>({...acc,[item.category]:(acc[item.category]||0)+item.amount}),{})).slice(0,5).map(([category,value],index)=><div key={category} className="flex items-center text-xs"><i className="mr-2 h-2 w-2 rounded-full" style={{background:['#f26a3d','#159a91','#6187d8','#e6b24a','#a7b0bd'][index]}}/><span className="text-slate-400">{category}</span><span className="ml-auto">{money(value,workspace.currency)}</span></div>)}</div></Panel>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[1.2fr_.8fr]"><Panel title="Recent sales" action={<button onClick={()=>setActive('Sales')} className="text-xs text-blue-400">View sales <ArrowRight size={13} className="inline"/></button>}><DataTable headers={['Order','Customer','Product','Amount','Status']} rows={matchingSales.slice(0,5).map((sale)=>[sale.id,sale.customer,sale.product,money(sale.amount,workspace.currency),sale.status])}/></Panel><Panel title="Stock alerts" action={<button onClick={()=>setActive('Inventory')} className="text-xs text-blue-400">Inventory <ArrowRight size={13} className="inline"/></button>}><div className="space-y-3">{workspace.products.filter((product)=>product.stock<=product.reorder).map((product)=><div key={product.id} className="flex items-center justify-between rounded-lg border border-slate-800/70 p-3"><div className="flex items-center gap-3"><div className="grid h-9 w-9 place-items-center rounded-lg bg-amber-400/10 text-amber-300"><Boxes size={17}/></div><div><div className="text-sm">{product.name}</div><div className="text-xs text-slate-500">{product.sku}</div></div></div><span className="text-xs text-amber-300">{product.stock} left</span></div>)}{workspace.products.every((product)=>product.stock>product.reorder)&&<p className="text-sm text-slate-500">All items are above reorder level.</p>}</div></Panel></div>
          </section>}

          {active === 'Sales' && <ModuleHeader title="Sales" description="Create and track orders, customers, payment status, and refunds." onAdd={()=>openModal('Create sale',[{name:'customer',label:'Customer'},{name:'product',label:'Product',options:workspace.products.map((item)=>item.name)},{name:'quantity',label:'Quantity',type:'number',min:'1',step:'1'},{name:'amount',label:'Total amount',type:'number',min:'0.01'},{name:'status',label:'Payment status',options:['Paid','Pending','Overdue']}],addSale)} onExport={()=>exportCsv('profitpilot-sales.csv',workspace.sales.map(({id,customer,product,quantity,amount,status,date})=>({id,customer,product,quantity,amount,status,date})))}/>}
          {active === 'Sales' && <section className="mt-4"><Panel title={`${matchingSales.length} orders`}><DataTable headers={['Order','Customer','Product','Qty','Amount','Status','Date','Actions']} rows={matchingSales.map((sale)=>[sale.id,sale.customer,sale.product,sale.quantity,money(sale.amount,workspace.currency),<select key={sale.id} aria-label={`Update status for ${sale.id}`} value={sale.status} onChange={(event)=>changeSaleStatus(sale,event.target.value as Sale['status'])} className="rounded-md border border-slate-700 bg-[#101827] px-2 py-1 text-xs"><option>Paid</option><option>Pending</option><option>Overdue</option><option>Refunded</option></select>,sale.date,<button key={`del-${sale.id}`} title="Delete order" onClick={()=>deleteWorkspaceRecord('sales',sale.id)} className="text-slate-500 hover:text-rose-400"><Trash2 size={15}/></button>])}/></Panel></section>}

          {active === 'Finance' && <><ModuleHeader title="Finance" description="Track expenses and review a live profit and loss summary." onAdd={()=>openModal('Record expense',[{name:'category',label:'Category',options:['Payroll','Marketing','Operations','Rent','Taxes','Inventory','Other']},{name:'description',label:'Description'},{name:'amount',label:'Amount',type:'number',min:'0.01'},{name:'date',label:'Date',type:'date'}],addExpense)} onExport={()=>exportCsv('profitpilot-expenses.csv',workspace.expenses.map(({id,category,description,amount,date})=>({id,category,description,amount,date})))}/><div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3"><SummaryCard title="Net sales" value={money(totals.revenue,workspace.currency)} note="Excludes refunded orders"/><SummaryCard title="Operating expenses" value={money(totals.expenses,workspace.currency)} note={`${workspace.expenses.length} recorded expenses`}/><SummaryCard title="Net profit" value={money(totals.net,workspace.currency)} note={`Net margin ${totals.margin.toFixed(1)}%`}/></div><section className="mt-4"><Panel title="Profit & loss snapshot"><div className="divide-y divide-slate-800/70"><FinancialRow label="Net sales revenue" value={totals.revenue} currency={workspace.currency}/><FinancialRow label="Estimated cost of goods sold" value={-workspace.sales.filter((sale)=>sale.status!=='Refunded').reduce((sum,sale)=>sum+(workspace.products.find((product)=>product.name===sale.product)?.cost??0)*sale.quantity,0)} currency={workspace.currency}/><FinancialRow label="Gross profit" value={totals.gross} currency={workspace.currency} strong/><FinancialRow label="Operating expenses" value={-totals.expenses} currency={workspace.currency}/><FinancialRow label="Net profit" value={totals.net} currency={workspace.currency} strong/></div><p className="mt-3 text-xs text-slate-500">Estimate: cost of goods sold uses recorded order quantities and current product costs.</p></Panel></section><section className="mt-4"><Panel title="Expense register"><DataTable headers={['Reference','Category','Description','Amount','Date','Actions']} rows={matchingExpenses.map((expense)=>[expense.id,expense.category,expense.description,money(expense.amount,workspace.currency),expense.date,<button key={`del-${expense.id}`} title="Delete expense" onClick={()=>deleteWorkspaceRecord('expenses',expense.id)} className="text-slate-500 hover:text-rose-400"><Trash2 size={15}/></button>])}/></Panel></section></>}

          {active === 'Inventory' && <><ModuleHeader title="Inventory" description="Update products, pricing, and stock levels." onAdd={()=>openModal('Add product',[{name:'name',label:'Product name'},{name:'sku',label:'SKU'},{name:'price',label:'Selling price',type:'number',min:'0.01'},{name:'cost',label:'Unit cost',type:'number',min:'0'},{name:'stock',label:'Opening stock',type:'number',min:'0',step:'1'},{name:'reorder',label:'Reorder level',type:'number',min:'0',step:'1'}],addProduct)} onExport={()=>exportCsv('profitpilot-inventory.csv',workspace.products.map(({id,name,sku,price,cost,stock,reorder})=>({id,name,sku,price,cost,stock,reorder})))}/><section className="mt-4"><Panel title={`${matchingProducts.length} products · ${workspace.products.filter((item)=>item.stock<=item.reorder).length} low stock`}><DataTable headers={['Product','SKU','Price','Unit cost','Stock','Status','Actions']} rows={matchingProducts.map((product)=>[product.name,product.sku,money(product.price,workspace.currency),money(product.cost,workspace.currency),<div key={product.id} className="flex items-center gap-2"><button onClick={()=>changeStock(product,-1)} className="grid h-6 w-6 place-items-center rounded border border-slate-700">−</button><span className="w-6 text-center">{product.stock}</span><button onClick={()=>changeStock(product,1)} className="grid h-6 w-6 place-items-center rounded border border-slate-700">+</button></div>,<span key={`st-${product.id}`} className={`rounded-full px-2 py-1 text-[10px] ${product.stock<=product.reorder?'bg-amber-400/10 text-amber-300':'bg-emerald-400/10 text-emerald-300'}`}>{product.stock<=product.reorder?'Reorder':'In stock'}</span>,<button key={`del-${product.id}`} title="Delete product" onClick={()=>deleteWorkspaceRecord('products',product.id)} className="text-slate-500 hover:text-rose-400"><Trash2 size={15}/></button>])}/></Panel></section></>}

          {active === 'Employees' && <><ModuleHeader title="Employees" description="Manage your team and review tracked sales performance." onAdd={()=>openModal('Add employee',[{name:'name',label:'Full name'},{name:'email',label:'Email',type:'email'},{name:'role',label:'Role',options:['Super Admin','Company Admin','Finance Manager','Sales Manager','Employee']}],addEmployee)} onExport={()=>exportCsv('profitpilot-employees.csv',workspace.employees.map(({id,name,email,role,sales})=>({id,name,email,role,sales})))}/><section className="mt-4"><Panel title={`${workspace.employees.length} team members`}><DataTable headers={['Employee','Email','Role','Tracked sales','Actions']} rows={workspace.employees.filter((employee)=>`${employee.name} ${employee.email} ${employee.role}`.toLowerCase().includes(search.toLowerCase())).map((employee)=>[employee.name,employee.email,employee.role,money(employee.sales,workspace.currency),<button key={`del-${employee.id}`} title="Delete employee" onClick={()=>deleteWorkspaceRecord('employees',employee.id)} className="text-slate-500 hover:text-rose-400"><Trash2 size={15}/></button>])}/></Panel></section></>}

          {active === 'AI Assistant' && <section><div className="mb-5"><h2 className="text-2xl font-semibold">AI business assistant</h2><p className="mt-1 text-sm text-slate-500">Ask a question about the current workspace records.</p></div><Panel title={<span className="flex items-center gap-2"><Sparkles size={16} className="text-violet-400"/>Business insights</span>}><div className="space-y-4">{answers.length===0&&<div className="rounded-lg border border-slate-800 bg-[#0a101c] p-4 text-sm text-slate-400">Try asking “What is our profit margin?”, “Which expenses are highest?” or “Which products need restocking?”</div>}{answers.map((item,index)=><div key={index} className="space-y-2"><div className="ml-auto w-fit max-w-[85%] rounded-xl rounded-br-sm bg-blue-500/15 px-4 py-3 text-sm text-blue-100">{item.question}</div><div className="flex max-w-[90%] gap-3 rounded-xl border border-slate-800 bg-[#0a101c] p-4 text-sm leading-6 text-slate-300"><Sparkles size={16} className="mt-1 shrink-0 text-violet-400"/>{item.answer}</div></div>)}</div><form onSubmit={(event)=>{event.preventDefault();askAssistant()}} className="mt-5 flex gap-2"><input value={question} onChange={(event)=>setQuestion(event.target.value)} placeholder="Ask about profit, expenses, inventory, or sales..." className="h-11 min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#080d18] px-4 text-sm outline-none focus:border-blue-500"/><button className="flex h-11 items-center gap-2 rounded-lg bg-blue-500 px-4 text-sm font-medium hover:bg-blue-400"><Sparkles size={15}/>Ask</button></form><p className="mt-3 text-[11px] text-slate-600">Insights use data available in this browser session; no external AI service is connected.</p></Panel></section>}

          {active === 'Settings' && <section className="max-w-3xl"><div className="mb-5"><h2 className="text-2xl font-semibold">Settings</h2><p className="mt-1 text-sm text-slate-500">Manage your workspace preferences.</p></div><Panel title="Business workspace" subtitle="Name and currency are saved to your private workspace."><form onSubmit={(event)=>{event.preventDefault();void saveWorkspaceSettings()}} className="space-y-4"><LabelledInput label="Business name"><input value={settings.company} onChange={(event)=>setSettings((current)=>({...current,company:event.target.value}))} required className={inputClass}/></LabelledInput><LabelledInput label="Display currency"><select value={settings.currency} onChange={(event)=>setSettings((current)=>({...current,currency:event.target.value}))} className={inputClass}><option value="USD">USD — US Dollar</option><option value="EUR">EUR — Euro</option><option value="GBP">GBP — British Pound</option><option value="INR">INR — Indian Rupee</option><option value="CAD">CAD — Canadian Dollar</option><option value="AUD">AUD — Australian Dollar</option><option value="JPY">JPY — Japanese Yen</option></select></LabelledInput><label className="flex items-center justify-between rounded-lg border border-slate-800 p-4"><span><span className="block text-sm font-medium">Notifications</span><span className="text-xs text-slate-500">Show notification center alerts in this session.</span></span><input type="checkbox" checked={settings.notifications} onChange={(event)=>setSettings((current)=>({...current,notifications:event.target.checked}))} className="h-4 w-4 accent-blue-500"/></label><button className="h-10 rounded-lg bg-blue-500 px-4 text-sm font-semibold hover:bg-blue-400">Save settings</button></form></Panel><Panel title="Account" className="mt-4" subtitle="Your account is connected through a verified OAuth identity."><div className="flex flex-wrap items-center justify-between gap-3"><div className="text-sm text-slate-300">Signed in as <b>{authSession?.user.email}</b><div className="mt-1 text-xs text-slate-500">{authSession?.user.name} · Created {authSession?.user.createdAt.slice(0, 10)}</div></div><button onClick={()=>void logout()} className="flex h-9 items-center gap-2 rounded-lg border border-slate-700 px-3 text-xs hover:bg-slate-800"><LogOut size={14}/>Sign out</button></div></Panel></section>}
        </div>
      </main>
      {notice && <div role="status" className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-lg border border-slate-700 bg-[#111827] px-4 py-3 text-sm shadow-xl"><Check size={16} className="text-emerald-400"/>{notice}<button onClick={()=>setNotice('')} className="ml-2 text-slate-500"><X size={14}/></button></div>}
      {modal && <FormModal title={modal.title} fields={modal.fields} onClose={()=>setModal(null)} onSave={modal.save}/>}
    </div>
  )
}

const loginHighlights = ['cash flow','sales trends','team performance'] as const
const inputClass = 'mt-1 h-10 w-full rounded-lg border border-slate-700 bg-[#080d18] px-3 text-sm text-slate-100 outline-none focus:border-blue-500'
function Landing({onLogin,onDemo}:{onLogin:()=>void;onDemo:()=>void}) {
  return (
    <div className="relative isolate min-h-screen bg-[#f7f8fa] text-slate-900">
      <CurrencyWind/>
      <header className="relative z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-[72px] max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-3">
          <Link to="/" className="flex items-center gap-2.5" aria-label="ProfitPilot AI home">
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-slate-900 text-white"><CircleDollarSign size={19}/></span>
            <span className="text-base font-semibold tracking-tight">ProfitPilot AI</span>
          </Link>
          <nav aria-label="Main navigation" className="flex items-center gap-4 text-sm text-slate-600 sm:gap-7">
            <a href="#what-it-does" className="hover:text-slate-950">What it does</a>
            <a href="#purpose" className="hidden hover:text-slate-950 sm:block">Our purpose</a>
            <Link to="/services" className="hover:text-slate-950">Services</Link>
            <Link to="/founder" className="hover:text-slate-950">Founder</Link>
          </nav>
          <div className="flex items-center gap-2">
            <button onClick={onLogin} className="rounded-md px-3 py-2 text-sm text-slate-600 hover:text-slate-950">Log in</button>
            <button onClick={onDemo} className="rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-700">Get started</button>
          </div>
        </div>
      </header>
      <main className="relative z-10 mx-auto max-w-6xl px-5">
        <section className="max-w-3xl py-20 sm:py-28">
          <p className="text-sm font-medium text-teal-700">A business overview platform</p>
          <h1 className="mt-4 text-4xl font-semibold leading-tight tracking-tight text-slate-950 sm:text-6xl">Understand your business. Make informed decisions.</h1>
          <p className="mt-6 max-w-2xl text-base leading-7 text-slate-600 sm:text-lg sm:leading-8">
            ProfitPilot AI brings sales, expenses, inventory, and team performance into one place, helping business owners see how their company is doing without piecing together separate reports.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <button onClick={onDemo} className="rounded-md bg-slate-900 px-5 py-3 text-sm font-medium text-white hover:bg-slate-700">Create your workspace</button>
            <button onClick={onLogin} className="rounded-md border border-slate-300 bg-white px-5 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50">Log in</button>
          </div>
          <p className="mt-4 text-xs text-slate-500">Sign in with Google or explore the read-only sample workspace. No payment details are needed.</p>
        </section>

        <section id="what-it-does" className="scroll-mt-24 border-t border-slate-200 py-14 sm:py-16">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-semibold tracking-tight text-slate-950">What is ProfitPilot for?</h2>
            <p className="mt-3 leading-7 text-slate-600">It is designed to give small and growing companies a practical view of day-to-day business activity and financial performance.</p>
          </div>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            <div className="border-t-2 border-slate-900 bg-white p-5">
              <BarChart3 size={20} className="text-teal-700"/>
              <h3 className="mt-4 font-semibold text-slate-900">Follow sales</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">Review orders, customers, payments, and sales trends in one view.</p>
            </div>
            <div className="border-t-2 border-slate-900 bg-white p-5">
              <WalletCards size={20} className="text-teal-700"/>
              <h3 className="mt-4 font-semibold text-slate-900">Understand finances</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">Organize revenue and expenses to better understand profit and costs.</p>
            </div>
            <div className="border-t-2 border-slate-900 bg-white p-5">
              <Boxes size={20} className="text-teal-700"/>
              <h3 className="mt-4 font-semibold text-slate-900">Manage operations</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">Keep an eye on products, stock levels, and employee performance.</p>
            </div>
          </div>
        </section>

        <section id="purpose" className="scroll-mt-24 border-t border-slate-200 py-14 sm:py-16">
          <div className="grid gap-6 md:grid-cols-[1fr_1.2fr] md:gap-16">
            <div>
              <p className="text-sm font-medium text-teal-700">Why we are building it</p>
              <h2 className="mt-3 text-2xl font-semibold leading-tight tracking-tight text-slate-950">Make business information easier to use.</h2>
            </div>
            <div className="space-y-4 text-sm leading-7 text-slate-600 sm:text-base">
              <p>Many teams spend time switching between spreadsheets and tools just to answer basic questions about sales, spending, and stock.</p>
              <p>ProfitPilot’s purpose is to bring those everyday signals together, make potential issues easier to notice, and help owners choose their next steps with more clarity.</p>
              <p className="text-sm text-slate-500">Accounts, workspace setup, workspace settings, and dashboard reads are connected to the database. The data-entry controls and insights are still a session-only preview.</p>
            </div>
          </div>
        </section>

        <section className="mb-16 border-y border-slate-200 py-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div><h2 className="font-semibold text-slate-900">Create your private workspace</h2><p className="mt-1 text-sm text-slate-600">Sign in with Google to set up your business account.</p></div>
            <button onClick={onDemo} className="w-fit rounded-md bg-slate-900 px-5 py-3 text-sm font-medium text-white hover:bg-slate-700">Get started</button>
          </div>
        </section>
      </main>
      <footer className="relative z-10 border-t border-slate-200 bg-white px-5 py-5">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <span className="font-medium text-slate-700">ProfitPilot AI</span>
          <span>Helping businesses understand sales, finances, and operations.</span>
          <button onClick={onLogin} className="hover:text-slate-900">Log in</button>
        </div>
      </footer>
    </div>
  )
}
function Login({onBack,oauthError,onOAuthError}:{onBack:()=>void;oauthError:string;onOAuthError:(message:string)=>void}) {
  const [highlightIndex,setHighlightIndex]=useState(0)
  const [pendingProvider,setPendingProvider]=useState<OAuthProvider|null>(null)
  const [demoPending,setDemoPending]=useState(false)
  useEffect(()=>{
    const timer=window.setInterval(()=>setHighlightIndex((current)=>(current+1)%loginHighlights.length),2800)
    return ()=>window.clearInterval(timer)
  },[])

  async function startSocialLogin(provider: OAuthProvider) {
    onOAuthError('')
    setPendingProvider(provider)
    try {
      const response = await fetch(`/api/auth/${provider}/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ origin: window.location.origin }),
      })
      const result = await response.json() as { authorizationUrl?: unknown; error?: unknown }
      if (!response.ok || typeof result.authorizationUrl !== 'string') {
        throw new Error(typeof result.error === 'string' ? result.error : `${provider} sign-in could not be started.`)
      }
      const authorizationUrl = new URL(result.authorizationUrl)
      const expectedOrigin = provider === 'google' ? 'https://accounts.google.com' : 'https://appleid.apple.com'
      if (authorizationUrl.origin !== expectedOrigin) throw new Error('The sign-in provider URL is invalid.')
      window.location.assign(authorizationUrl.toString())
    } catch (error) {
      onOAuthError(error instanceof Error ? error.message : 'Social sign-in could not be started.')
      setPendingProvider(null)
    }
  }

  async function signInToDemo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onOAuthError('')
    setDemoPending(true)
    const form = new FormData(event.currentTarget)
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: form.get('email'),
          password: form.get('password'),
        }),
      })
      const result = await response.json() as { error?: unknown }
      if (!response.ok) {
        throw new Error(typeof result.error === 'string' ? result.error : 'Demo sign-in could not be completed.')
      }
      window.location.assign('/')
    } catch (error) {
      onOAuthError(error instanceof Error ? error.message : 'Demo sign-in could not be completed.')
      setDemoPending(false)
    }
  }

  return (
    <main className="login-screen">
      <HexagonBackground className="absolute inset-0"/>
      <div className="login-layout">
        <section className="login-story">
          <button onClick={onBack} className="login-brand">
            <span className="login-brand-mark"><CircleDollarSign size={19}/></span>
            <span>ProfitPilot <b>AI</b></span>
          </button>

          <div className="login-story-content">
            <div className="login-eyebrow"><Sparkles size={15}/> YOUR BUSINESS, IN FOCUS</div>
            <p className="login-overline">ONE WORKSPACE. A CLEARER WAY FORWARD.</p>
            <h1>Make every decision count.</h1>
            <p className="login-story-copy">Bring your numbers together, see what matters, and move your business forward with confidence.</p>
            <p className="login-swapping-line">
              One clearer view of{' '}
              <SwappingText text={loginHighlights[highlightIndex]} className="login-swapping-text"/>
            </p>
            <div className="login-typing-line" aria-label="Plan with clarity. Move with confidence. Grow on purpose.">
              <span aria-hidden="true">
                <TypingText text={['Plan with clarity.','Move with confidence.','Grow on purpose.']} loop>
                  <TypingTextCursor />
                </TypingText>
              </span>
            </div>
          </div>

          <p className="login-footer">ProfitPilot AI <span>·</span> Private business workspace</p>
        </section>

        <section className="login-form-wrap" aria-label="Sign in to ProfitPilot">
          <div className="login-form-card">
            <button onClick={onBack} className="login-brand login-mobile-brand">
              <span className="login-brand-mark"><CircleDollarSign size={19}/></span>
              <span>ProfitPilot <b>AI</b></span>
            </button>

            <div className="login-form-heading">
              <p className="login-overline">WELCOME TO PROFITPILOT</p>
              <h2>Sign in or get started</h2>
              <p>Use a verified Google account to securely access or create your private workspace.</p>
            </div>

            <div className="login-oauth-buttons">
              <button type="button" className="login-oauth-button" disabled={pendingProvider !== null || demoPending} onClick={() => void startSocialLogin('google')}>
                <svg viewBox="0 0 48 48" aria-hidden="true">
                  <path fill="#FFC107" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11c-.5 2.5-1.9 4.7-4.1 6.2l6.6 5.1c3.9-3.6 6.1-8.8 6.1-15Z"/>
                  <path fill="#4CAF50" d="M24 44c5.5 0 10.1-1.8 13.5-4.8l-6.6-5.1c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4l-6.8 5.2C9.2 39.5 16.1 44 24 44Z"/>
                  <path fill="#FF3D00" d="M12.6 27.7a12 12 0 0 1 0-7.4l-6.8-5.2a20 20 0 0 0 0 17.8l6.8-5.2Z"/>
                  <path fill="#1976D2" d="M24 12.1c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 6.1 29.5 4 24 4 16.1 4 9.2 8.5 5.8 15.1l6.8 5.2c1.6-4.8 6.1-8.2 11.4-8.2Z"/>
                </svg>
                {pendingProvider === 'google' ? 'Connecting to Google…' : 'Continue with Google'}
              </button>
              <button type="button" className="login-oauth-button" disabled={pendingProvider !== null || demoPending} onClick={() => void startSocialLogin('apple')}>
                <Apple size={19} strokeWidth={1.8}/>
                {pendingProvider === 'apple' ? 'Connecting to Apple…' : 'Continue with Apple'}
              </button>
            </div>
            {oauthError && <p className="login-oauth-error" role="alert">{oauthError}</p>}
            <div className="my-5 flex items-center gap-3 text-[10px] uppercase tracking-[.16em] text-slate-500"><span className="h-px flex-1 bg-slate-800"/><span>or explore the demo</span><span className="h-px flex-1 bg-slate-800"/></div>
            <form onSubmit={(event) => void signInToDemo(event)} className="space-y-3">
              <label className="block text-xs text-slate-400">Demo email
                <input name="email" type="email" required autoComplete="username" defaultValue="demo@profitpilot.ai" className="mt-1 h-10 w-full rounded-lg border border-slate-700 bg-[#080d18] px-3 text-sm text-slate-100 outline-none focus:border-blue-500"/>
              </label>
              <label className="block text-xs text-slate-400">Demo password
                <input name="password" type="password" required autoComplete="current-password" defaultValue="Demo1234!" className="mt-1 h-10 w-full rounded-lg border border-slate-700 bg-[#080d18] px-3 text-sm text-slate-100 outline-none focus:border-blue-500"/>
              </label>
              <button type="submit" disabled={demoPending || pendingProvider !== null} className="login-oauth-button disabled:cursor-not-allowed disabled:opacity-60">
                {demoPending ? 'Opening sample workspace…' : 'Continue with demo account'}
              </button>
              <p className="text-center text-[11px] leading-5 text-slate-500">Shared fictional sample data · read-only · credentials are prefilled</p>
            </form>
            <p className="mt-5 text-center text-xs leading-5 text-slate-500">A verified email from your identity provider is required. New users will set up their business workspace after sign-in.</p>
            <button onClick={onBack} className="login-back">Back to home</button>
            <p className="login-disclaimer">Your account is protected by a secure, server-managed session.</p>
          </div>
        </section>
      </div>
    </main>
  )
}

function LoginTransition({ title, description }: { title: string; description: string }) {
  return (
    <main className="login-transition" role="status" aria-live="polite">
      <FireworksBackground className="absolute inset-0"/>
      <div className="login-transition-message">
        <span><Sparkles size={14}/> SECURE SESSION</span>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
    </main>
  )
}

function Onboarding({ userName, onSubmit, error }: {
  userName: string
  onSubmit: (form: WorkspaceForm) => void
  error: string
}) {
  const [form, setForm] = useState<WorkspaceForm>({
    name: '',
    businessType: '',
    industry: '',
    businessSize: 'solo',
    currency: 'USD',
  })

  return (
    <main className="login-screen">
      <HexagonBackground className="absolute inset-0"/>
      <section className="relative z-10 mx-auto w-full max-w-xl px-5 py-12">
        <div className="rounded-2xl border border-slate-800 bg-[#0b111d]/95 p-6 shadow-2xl sm:p-9">
          <div className="login-brand mb-8">
            <span className="login-brand-mark"><CircleDollarSign size={19}/></span>
            <span>ProfitPilot <b>AI</b></span>
          </div>
          <p className="login-overline">ONE LAST STEP</p>
          <h1 className="mt-2 text-3xl font-semibold text-white">Set up your workspace</h1>
          <p className="mt-2 text-sm leading-6 text-slate-400">Welcome, {userName}. Your workspace will be private to your account.</p>
          <form
            className="mt-7 space-y-4"
            onSubmit={(event) => {
              event.preventDefault()
              onSubmit(form)
            }}
          >
            <LabelledInput label="Business name">
              <input
                autoComplete="organization"
                required
                minLength={2}
                maxLength={100}
                value={form.name}
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                className={inputClass}
              />
            </LabelledInput>
            <LabelledInput label="Business type">
              <select
                required
                value={form.businessType}
                onChange={(event) => setForm((current) => ({ ...current, businessType: event.target.value }))}
                className={inputClass}
              >
                <option value="" disabled>Select a business type</option>
                <option>Retail</option>
                <option>E-commerce</option>
                <option>Professional services</option>
                <option>Software / SaaS</option>
                <option>Manufacturing</option>
                <option>Other</option>
              </select>
            </LabelledInput>
            <LabelledInput label="Industry">
              <input
                required
                minLength={2}
                maxLength={80}
                value={form.industry}
                onChange={(event) => setForm((current) => ({ ...current, industry: event.target.value }))}
                className={inputClass}
              />
            </LabelledInput>
            <div className="grid gap-4 sm:grid-cols-2">
              <LabelledInput label="Business size">
                <select
                  value={form.businessSize}
                  onChange={(event) => setForm((current) => ({ ...current, businessSize: event.target.value }))}
                  className={inputClass}
                >
                  <option value="solo">Just me</option>
                  <option value="1-10">1–10 employees</option>
                  <option value="11-50">11–50 employees</option>
                  <option value="51-200">51–200 employees</option>
                  <option value="201+">201+ employees</option>
                </select>
              </LabelledInput>
              <LabelledInput label="Currency">
                <select
                  value={form.currency}
                  onChange={(event) => setForm((current) => ({ ...current, currency: event.target.value }))}
                  className={inputClass}
                >
                  <option value="USD">USD — US Dollar</option>
                  <option value="EUR">EUR — Euro</option>
                  <option value="GBP">GBP — British Pound</option>
                  <option value="INR">INR — Indian Rupee</option>
                  <option value="CAD">CAD — Canadian Dollar</option>
                  <option value="AUD">AUD — Australian Dollar</option>
                  <option value="JPY">JPY — Japanese Yen</option>
                </select>
              </LabelledInput>
            </div>
            {error && <p className="login-oauth-error" role="alert">{error}</p>}
            <button type="submit" className="login-submit w-full justify-center">Create private workspace <ArrowRight size={16}/></button>
          </form>
        </div>
      </section>
    </main>
  )
}

function MetricCard({label,value,change,positive,icon:Icon,currency:_currency}:{label:string;value:string;change:string;positive:boolean;icon:typeof ArrowUpRight;currency:string}) { return <div className="rounded-xl border border-slate-800/80 bg-[#0d1422] p-4"><div className="flex items-center justify-between"><span className="text-xs text-slate-500">{label}</span><Icon size={16} className={positive?'text-emerald-400':'text-rose-400'}/></div><div className="mt-3 text-xl font-semibold tracking-tight sm:text-2xl">{value}</div><div className={`mt-2 text-xs ${positive?'text-emerald-400':'text-rose-400'}`}>{change}<span className="ml-1 text-slate-600">vs prior period</span></div></div> }
function Panel({title,subtitle,action,children,className=''}:{title:ReactNode;subtitle?:string;action?:ReactNode;children:ReactNode;className?:string}) { return <div className={`rounded-xl border border-slate-800/80 bg-[#0d1422] ${className}`}><div className="flex items-center justify-between border-b border-slate-800/70 px-5 py-4"><div><div className="font-medium">{title}</div>{subtitle&&<div className="mt-1 text-xs text-slate-500">{subtitle}</div>}</div>{action}</div><div className="p-5">{children}</div></div> }
function DataTable({headers,rows}:{headers:string[];rows:ReactNode[][]}) { return <div className="-mx-5 -my-5 overflow-x-auto"><table className="w-full min-w-[640px] text-left text-xs"><thead className="text-slate-500"><tr>{headers.map((header)=><th key={header} className="whitespace-nowrap px-5 py-3 font-medium">{header}</th>)}</tr></thead><tbody>{rows.length?rows.map((row,index)=><tr key={index} className="border-t border-slate-800/50 text-slate-300">{row.map((cell,column)=><td key={column} className="whitespace-nowrap px-5 py-3">{cell}</td>)}</tr>):<tr><td colSpan={headers.length} className="px-5 py-12 text-center text-slate-500">No matching records yet.</td></tr>}</tbody></table></div> }
function ModuleHeader({title,description,onAdd,onExport}:{title:string;description:string;onAdd:()=>void;onExport:()=>void}) { return <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-2xl font-semibold">{title}</h2><p className="mt-1 text-sm text-slate-500">{description}</p></div><div className="flex gap-2"><button onClick={onExport} className="flex h-9 items-center gap-2 rounded-lg border border-slate-800 px-3 text-xs text-slate-300 hover:bg-slate-800"><Download size={14}/>Export CSV</button><button onClick={onAdd} className="flex h-9 items-center gap-2 rounded-lg bg-blue-500 px-3 text-xs font-semibold hover:bg-blue-400"><Plus size={15}/>Add new</button></div></div> }
function SummaryCard({title,value,note}:{title:string;value:string;note:string}) { return <div className="rounded-xl border border-slate-800 bg-[#0d1422] p-5"><div className="text-xs text-slate-500">{title}</div><div className="mt-2 text-2xl font-semibold">{value}</div><div className="mt-2 text-xs text-slate-500">{note}</div></div> }
function FinancialRow({label,value,currency,strong=false}:{label:string;value:number;currency:string;strong?:boolean}) { return <div className={`flex justify-between py-3 text-sm ${strong?'font-semibold text-slate-100':'text-slate-400'}`}><span>{label}</span><span className={value<0?'text-rose-300':''}>{money(Math.abs(value),currency)}{value<0?' −':''}</span></div> }
function LabelledInput({label,children}:{label:string;children:ReactNode}) { return <label className="block text-sm text-slate-300">{label}{children}</label> }
function FormModal({title,fields,onClose,onSave}:{title:string;fields:Field[];onClose:()=>void;onSave:(values:Record<string,string>)=>void}) {
  const [values,setValues]=useState<Record<string,string>>(()=>Object.fromEntries(fields.map((field)=>[field.name,field.options?.[0]??''])))
  return <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" onMouseDown={(event)=>{if(event.target===event.currentTarget)onClose()}}><form onSubmit={(event)=>{event.preventDefault();onSave(values)}} className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-700 bg-[#0d1422] shadow-2xl"><div className="flex items-center justify-between border-b border-slate-800 px-5 py-4"><h2 className="font-semibold">{title}</h2><button type="button" onClick={onClose} className="text-slate-500 hover:text-white"><X size={18}/></button></div><div className="space-y-4 p-5">{fields.map((field)=><LabelledInput key={field.name} label={field.label}>{field.options?<select required={field.required!==false} value={values[field.name]||field.options[0]} onChange={(event)=>setValues((current)=>({...current,[field.name]:event.target.value}))} className={inputClass}>{field.options.map((option)=><option key={option}>{option}</option>)}</select>:<input required={field.required!==false} type={field.type||'text'} min={field.min} step={field.step} value={values[field.name]||''} onChange={(event)=>setValues((current)=>({...current,[field.name]:event.target.value}))} className={inputClass}/>}</LabelledInput>)}</div><div className="flex justify-end gap-2 border-t border-slate-800 px-5 py-4"><button type="button" onClick={onClose} className="h-9 rounded-lg border border-slate-700 px-4 text-sm">Cancel</button><button className="h-9 rounded-lg bg-blue-500 px-4 text-sm font-semibold hover:bg-blue-400">Save</button></div></form></div>
}

export default App
