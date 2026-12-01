import React, { useState, useEffect, useMemo } from 'react';
import { supabase, isConfigured } from './supabaseClient';
import {
  Plus, Send, Download, Upload, Shield, LogOut, Search, Copy, Check, Pencil, Trash2
} from 'lucide-react';

const EVENT_DAYS = [
  'Day 1 - 23rd January 2027',
  'Day 2 - 24th January 2027',
  'Day 3 - 25th January 2027'
];

const LANGUAGES = ['Marathi', 'Hindi', 'English', 'Punjabi', 'Gujarati'];
const ITEM_TYPES = ['Speech', 'Group Song', 'Skit', 'Poem', 'Filler', 'Panel Discussion', 'Stage Secretary'];
const ROLES = ['Grand Admin', 'Sector Admin', 'Branch Admin', 'Reviewer'];

export default function App() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [authEmail, setAuthEmail] = useState('');
  const [authStatus, setAuthStatus] = useState('');
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState('proposals');
  const [proposals, setProposals] = useState([]);
  const [usersList, setUsersList] = useState([]);
  const [milestones, setMilestones] = useState([]);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [filterDay, setFilterDay] = useState('All');
  const [filterSector, setFilterSector] = useState('All');
  const [filterStatus, setFilterStatus] = useState('All');

  // Modals & Forms
  const [showNewProposalModal, setShowNewProposalModal] = useState(false);
  const [selectedProposal, setSelectedProposal] = useState(null);
  const [newUserForm, setNewUserForm] = useState({
    email: '', full_name: '', role: 'Branch Admin', assigned_sector: '', assigned_branch: ''
  });
  const [editingUser, setEditingUser] = useState(null);
  const [inviteMessage, setInviteMessage] = useState('');
  const [copiedWhatsApp, setCopiedWhatsApp] = useState(false);

  const [newProposalForm, setNewProposalForm] = useState({
    event_day: EVENT_DAYS[0],
    language: 'Marathi',
    sector: '',
    branch: '',
    item_type: 'Speech',
    item_title: '',
    description: '',
    total_presenters: 1,
    duration_mm_ss: '05:00',
    primary_presenter: '',
    presenter_contact: '',
    secondary_presenter: '',
    proposed_by: '',
    audio_v1_url: ''
  });

  useEffect(() => {
    if (!isConfigured) {
      setLoading(false);
      return;
    }
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session) loadUserAndData(session.user.email);
      else setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      if (session) loadUserAndData(session.user.email);
      else {
        setProfile(null);
        setLoading(false);
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  async function loadUserAndData(email) {
    setLoading(true);
    const { data: userRow } = await supabase
      .from('samagam_users')
      .select('*')
      .ilike('email', email)
      .eq('active', true)
      .single();

    if (!userRow) {
      setProfile({ unauthorized: true, email });
      setLoading(false);
      return;
    }
    setProfile(userRow);
    setNewProposalForm(prev => ({
      ...prev,
      sector: userRow.assigned_sector !== 'All' ? userRow.assigned_sector : '',
      branch: userRow.assigned_branch !== 'All' ? userRow.assigned_branch : '',
      proposed_by: userRow.full_name
    }));

    const [{ data: propData }, { data: mileData }] = await Promise.all([
      supabase.from('samagam_proposals').select('*').order('sr_no', { ascending: true }),
      supabase.from('samagam_milestones').select('*').order('due_date', { ascending: true })
    ]);

    setProposals(propData || []);
    setMilestones(mileData || []);

    if (userRow.role === 'Grand Admin') {
      const { data: allUsers } = await supabase.from('samagam_users').select('*').order('created_at', { ascending: false });
      setUsersList(allUsers || []);
    }
    setLoading(false);
  }

  // 1-Click Google OAuth Sign-In (Zero email rate limits!)
  async function handleGoogleLogin() {
    setAuthStatus('Redirecting to Google Sign-In...');
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin,
        queryParams: { prompt: 'select_account' }
      }
    });
    if (error) setAuthStatus('Google Sign-In Error: ' + error.message);
  }

  // Backup Email Magic Link Sign-In
  async function handleMagicLinkLogin(e) {
    e.preventDefault();
    setAuthStatus('Sending login link to your email...');
    const { error } = await supabase.auth.signInWithOtp({
      email: authEmail.trim(),
      options: { emailRedirectTo: window.location.origin }
    });
    if (error) setAuthStatus('Error: ' + error.message);
    else setAuthStatus('Login link sent! Please check your email inbox and click the link to open the portal.');
  }

  // Add New User + Send Email Invite (or Copy WhatsApp Message)
  async function handleAddUserAndSendEmail(e) {
    e.preventDefault();
    setInviteMessage('Saving user access...');
    const cleanEmail = newUserForm.email.trim().toLowerCase();

    const { error: dbError } = await supabase.from('samagam_users').upsert({
      email: cleanEmail,
      full_name: newUserForm.full_name.trim(),
      role: newUserForm.role,
      assigned_sector: newUserForm.role === 'Grand Admin' || newUserForm.role === 'Reviewer' ? 'All' : newUserForm.assigned_sector.trim(),
      assigned_branch: newUserForm.role === 'Branch Admin' ? newUserForm.assigned_branch.trim() : 'All',
      active: true
    });

    if (dbError) {
      setInviteMessage('Error saving user: ' + dbError.message);
      return;
    }

    const { error: mailError } = await supabase.auth.signInWithOtp({
      email: cleanEmail,
      options: { emailRedirectTo: window.location.origin }
    });

    if (mailError) {
      setInviteMessage(`Access granted to ${cleanEmail}! (Email server busy: ${mailError.message} — they can log in immediately using "Continue with Google" on ${window.location.origin}).`);
    } else {
      setInviteMessage(`Access granted & email invite sent to ${cleanEmail}! They can also sign in anytime with "Continue with Google".`);
    }

    setNewUserForm({ email: '', full_name: '', role: 'Branch Admin', assigned_sector: '', assigned_branch: '' });
    loadUserAndData(session.user.email);
  }

  // Edit User (Rename Name, Change Email, Change Role, Sector/Branch, Active Status)
  async function handleSaveEditedUser(e) {
    e.preventDefault();
    if (!editingUser) return;

    const cleanNewEmail = editingUser.email.trim().toLowerCase();
    const oldEmail = editingUser.original_email.trim().toLowerCase();
    const updatedSector = (editingUser.role === 'Grand Admin' || editingUser.role === 'Reviewer')
      ? 'All'
      : (editingUser.assigned_sector || '').trim() || 'All';
    const updatedBranch = editingUser.role === 'Branch Admin'
      ? (editingUser.assigned_branch || '').trim() || 'All'
      : 'All';

    if (cleanNewEmail !== oldEmail) {
      const { error: insertErr } = await supabase.from('samagam_users').upsert({
        email: cleanNewEmail,
        full_name: editingUser.full_name.trim(),
        role: editingUser.role,
        assigned_sector: updatedSector,
        assigned_branch: updatedBranch,
        active: editingUser.active
      });
      if (insertErr) {
        alert('Error updating email: ' + insertErr.message);
        return;
      }
      const { error: delErr } = await supabase.from('samagam_users').delete().eq('email', oldEmail);
      if (delErr) {
        alert('New email saved, but could not remove old email row (run the DELETE policy SQL): ' + delErr.message);
      }
    } else {
      const { error: updErr } = await supabase
        .from('samagam_users')
        .update({
          full_name: editingUser.full_name.trim(),
          role: editingUser.role,
          assigned_sector: updatedSector,
          assigned_branch: updatedBranch,
          active: editingUser.active
        })
        .eq('email', oldEmail);

      if (updErr) {
        alert('Error updating user: ' + updErr.message);
        return;
      }
    }

    setInviteMessage(`Updated user details for ${editingUser.full_name.trim()} (${cleanNewEmail}).`);
    setEditingUser(null);
    loadUserAndData(session.user.email);
  }

  // Delete User Access
  async function handleDeleteUser(userToDelete) {
    if (userToDelete.email.toLowerCase() === session.user.email.toLowerCase()) {
      alert('You cannot delete your own currently logged-in Grand Admin account.');
      return;
    }
    const confirmed = window.confirm(
      `Remove portal access for ${userToDelete.full_name} (${userToDelete.email})? They will immediately lose access to the app.`
    );
    if (!confirmed) return;

    const { error } = await supabase.from('samagam_users').delete().eq('email', userToDelete.email);
    if (error) {
      alert('Error deleting user: ' + error.message + '\n\nTip: Make sure you ran the Grand Admin DELETE policy SQL in Supabase.');
      return;
    }

    setInviteMessage(`Removed access for ${userToDelete.full_name} (${userToDelete.email}).`);
    loadUserAndData(session.user.email);
  }

  function copyWhatsAppInvite(user) {
    const scope = user.assigned_branch !== 'All'
      ? `${user.assigned_branch} Branch (${user.assigned_sector})`
      : user.assigned_sector !== 'All'
        ? `${user.assigned_sector} Sector`
        : 'Assigned Proposals';
    const msg = `Dhan Nirankar Ji ${user.full_name},\n\nYou have been granted *${user.role}* access (${scope}) for the *60th Maharashtra Sant Samagam 2027* Speaker & Proposal Portal.\n\nOpen link: ${window.location.origin}\nClick *"Continue with Google"* using your email: ${user.email}`;
    navigator.clipboard.writeText(msg);
    setCopiedWhatsApp(user.email);
    setTimeout(() => setCopiedWhatsApp(false), 2500);
  }

  async function handleCreateProposal(e) {
    e.preventDefault();
    const payload = {
      ...newProposalForm,
      audio_v1_date: newProposalForm.audio_v1_url ? new Date().toISOString().split('T')[0] : null
    };
    const { error } = await supabase.from('samagam_proposals').insert([payload]);
    if (error) {
      alert('Error adding proposal: ' + error.message);
      return;
    }
    setShowNewProposalModal(false);
    loadUserAndData(session.user.email);
  }

  async function handleUpdateProposal(updated) {
    const payload = { ...updated, updated_at: new Date().toISOString() };
    if (payload.audio_v2_url && !payload.audio_v2_date) {
      payload.audio_v2_date = new Date().toISOString().split('T')[0];
    }
    delete payload.overall_rating;
    const { error } = await supabase.from('samagam_proposals').update(payload).eq('id', updated.id);
    if (error) {
      alert('Error updating: ' + error.message);
      return;
    }
    setSelectedProposal(null);
    loadUserAndData(session.user.email);
  }

  function exportGoogleSheetCSV() {
    const headers = [
      'Sr No', 'Event Day', 'Language', 'Sector', 'Branch', 'Item Type', 'Title',
      'Presenter', 'Contact', 'Duration', 'Audio V1', 'Audio V2',
      'Reviewer 1', 'Feedback 1', 'Reviewer 2', 'Feedback 2', 'Reviewer 3', 'Feedback 3',
      'Overall Rating', 'Final Decision'
    ];
    const rows = proposals.map(p => [
      p.sr_no, p.event_day, p.language, p.sector, p.branch, p.item_type, p.item_title,
      p.primary_presenter, p.presenter_contact, p.duration_mm_ss, p.audio_v1_url, p.audio_v2_url,
      p.reviewer_1_name, p.feedback_r1, p.reviewer_2_name, p.feedback_r2, p.reviewer_3_name, p.feedback_r3,
      p.overall_rating, p.final_decision
    ].map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));

    const blob = new Blob([[headers.join(','), ...rows].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Sant_Samagam_2027_Proposals_${new Date().toISOString().slice(0,10)}.csv`;
    a.click();
  }

  async function handleCSVImport(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) return;
    const rowsToInsert = lines.slice(1).map(line => {
      const cols = line.split(',').map(c => c.replace(/^"|"$/g, '').trim());
      return {
        event_day: cols[0] || EVENT_DAYS[0],
        language: cols[1] || 'Marathi',
        sector: cols[2] || 'Pune City',
        branch: cols[3] || 'Main Branch',
        item_type: ITEM_TYPES.includes(cols[4]) ? cols[4] : 'Speech',
        item_title: cols[5] || 'Untitled Proposal',
        primary_presenter: cols[6] || 'Presenter',
        presenter_contact: cols[7] || '',
        duration_mm_ss: cols[8] || '05:00',
        audio_v1_url: cols[9] || ''
      };
    });
    const { error } = await supabase.from('samagam_proposals').insert(rowsToInsert);
    if (error) alert('Import error: ' + error.message);
    else {
      alert(`Imported ${rowsToInsert.length} proposals successfully!`);
      loadUserAndData(session.user.email);
    }
  }

  function getTimelineBadge(p) {
    if (p.final_decision === 'Yes') return { label: 'Approved & Ready', color: 'bg-emerald-100 text-emerald-800' };
    if (p.final_decision === 'Reserve') return { label: 'Reserve List', color: 'bg-amber-100 text-amber-800' };
    if (p.final_decision === 'No') return { label: 'Not Selected', color: 'bg-rose-100 text-rose-800' };
    if (!p.audio_v1_url) return { label: 'Pending Audio V1', color: 'bg-rose-50 text-rose-700 border border-rose-200' };
    if (!p.feedback_r1 && !p.feedback_r2 && !p.feedback_r3) return { label: 'Awaiting Reviewers', color: 'bg-amber-50 text-amber-700 border border-amber-200' };
    if (!p.audio_v2_url) return { label: 'Awaiting Updated Audio V2', color: 'bg-blue-50 text-blue-700 border border-blue-200' };
    return { label: 'Ready for Final Decision', color: 'bg-indigo-100 text-indigo-800' };
  }

  const filteredProposals = useMemo(() => {
    return proposals.filter(p => {
      const badge = getTimelineBadge(p).label;
      if (filterDay !== 'All' && p.event_day !== filterDay) return false;
      if (filterSector !== 'All' && p.sector !== filterSector) return false;
      if (filterStatus !== 'All' && badge !== filterStatus) return false;
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        return (
          p.item_title?.toLowerCase().includes(q) ||
          p.primary_presenter?.toLowerCase().includes(q) ||
          p.branch?.toLowerCase().includes(q) ||
          p.sector?.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [proposals, filterDay, filterSector, filterStatus, searchQuery]);

  if (!isConfigured) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-slate-100">
        <div className="max-w-lg bg-white p-8 rounded-2xl shadow-md border border-slate-200 space-y-4">
          <h1 className="text-2xl font-bold text-indigo-900">60th Maharashtra Sant Samagam 2027</h1>
          <p className="text-slate-600 text-sm">
            Connect your free Supabase database by adding <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in your Vercel Project Settings.
          </p>
        </div>
      </div>
    );
  }

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-slate-600 font-medium">Loading Samagam 2027 Portal...</div>;
  }

  // LOGIN SCREEN: Primary "Continue with Google" + Secondary Email Link
  if (!session) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-indigo-50 via-white to-slate-100">
        <div className="max-w-md w-full bg-white p-8 rounded-2xl shadow-lg border border-slate-200">
          <div className="text-center mb-6">
            <span className="inline-block px-3 py-1 bg-indigo-100 text-indigo-800 rounded-full text-xs font-semibold mb-2">
              60th Maharashtra Sant Samagam 2027
            </span>
            <h1 className="text-2xl font-bold text-slate-900">Speaker & Proposal Portal</h1>
            <p className="text-sm text-slate-500 mt-1">Sign in with your registered Gmail account</p>
          </div>

          {/* Primary 1-Click Google Sign-In Button */}
          <button
            type="button"
            onClick={handleGoogleLogin}
            className="w-full py-3.5 px-4 bg-white hover:bg-slate-50 text-slate-800 font-semibold rounded-xl border-2 border-slate-300 shadow-sm transition flex items-center justify-center gap-3 text-base"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"/>
              <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"/>
              <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"/>
              <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"/>
            </svg>
            Continue with Google (Recommended)
          </button>

          <div className="relative my-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200"></div>
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-white px-2 text-slate-400">Or sign in via email link</span>
            </div>
          </div>

          <form onSubmit={handleMagicLinkLogin} className="space-y-3">
            <input
              type="email"
              required
              placeholder="Enter registered email (name@gmail.com)"
              value={authEmail}
              onChange={e => setAuthEmail(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
            />
            <button
              type="submit"
              className="w-full py-2.5 bg-indigo-700 hover:bg-indigo-800 text-white font-semibold rounded-xl shadow-sm transition flex items-center justify-center gap-2 text-sm"
            >
              <Send className="w-4 h-4" /> Send Login Link to Email
            </button>
          </form>

          {authStatus && (
            <div className="mt-4 p-3 rounded-xl bg-indigo-50 text-indigo-900 text-xs border border-indigo-200">
              {authStatus}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Unauthorized Email Screen
  if (profile?.unauthorized) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-slate-50">
        <div className="max-w-md bg-white p-8 rounded-2xl shadow border border-rose-200 text-center space-y-4">
          <Shield className="w-12 h-12 text-rose-600 mx-auto" />
          <h2 className="text-xl font-bold text-slate-900">Access Not Assigned Yet</h2>
          <p className="text-sm text-slate-600">
            The email <strong>{profile.email}</strong> has not been added or is currently inactive. Please ask your Grand Admin to grant access to this email.
          </p>
          <button
            onClick={() => supabase.auth.signOut()}
            className="px-5 py-2.5 bg-slate-800 text-white rounded-xl text-sm font-medium"
          >
            Sign Out & Try Another Account
          </button>
        </div>
      </div>
    );
  }

  const isGrandAdmin = profile.role === 'Grand Admin';
  const canAddProposal = ['Grand Admin', 'Sector Admin', 'Branch Admin'].includes(profile.role);
  const sectors = ['All', ...new Set(proposals.map(p => p.sector).filter(Boolean))];

  return (
    <div className="min-h-screen bg-slate-50 pb-12">
      {/* Top Header */}
      <header className="bg-indigo-900 text-white shadow">
        <div className="max-w-7xl mx-auto px-4 py-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-lg md:text-xl font-bold">60th Maharashtra Sant Samagam 2027</h1>
            <p className="text-indigo-200 text-xs">
              Logged in as <strong>{profile.full_name}</strong> ({profile.role}
              {profile.assigned_branch !== 'All' ? ` • ${profile.assigned_branch}` : profile.assigned_sector !== 'All' ? ` • ${profile.assigned_sector}` : ''})
            </p>
          </div>
          <div className="flex items-center gap-2">
            {canAddProposal && (
              <button
                onClick={() => setShowNewProposalModal(true)}
                className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white font-semibold rounded-xl text-sm flex items-center gap-1.5 shadow"
              >
                <Plus className="w-4 h-4" /> Add Proposal
              </button>
            )}
            <button
              onClick={exportGoogleSheetCSV}
              className="px-3 py-2 bg-indigo-800 hover:bg-indigo-700 text-white rounded-xl text-xs font-medium flex items-center gap-1.5"
              title="Download CSV for Google Sheets"
            >
              <Download className="w-4 h-4" /> Export Sheet
            </button>
            <button
              onClick={() => supabase.auth.signOut()}
              className="px-3 py-2 bg-indigo-950 hover:bg-slate-800 text-indigo-200 rounded-xl text-xs flex items-center gap-1"
            >
              <LogOut className="w-4 h-4" /> Exit
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="max-w-7xl mx-auto px-4 flex gap-2 overflow-x-auto pb-2">
          <button
            onClick={() => setActiveTab('proposals')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition ${activeTab === 'proposals' ? 'bg-white text-indigo-900' : 'text-indigo-100 hover:bg-indigo-800'}`}
          >
            Proposals ({proposals.length})
          </button>
          <button
            onClick={() => setActiveTab('counts')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition ${activeTab === 'counts' ? 'bg-white text-indigo-900' : 'text-indigo-100 hover:bg-indigo-800'}`}
          >
            Branch & Day Counts
          </button>
          <button
            onClick={() => setActiveTab('timelines')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition ${activeTab === 'timelines' ? 'bg-white text-indigo-900' : 'text-indigo-100 hover:bg-indigo-800'}`}
          >
            Timelines
          </button>
          {isGrandAdmin && (
            <button
              onClick={() => setActiveTab('users')}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition ${activeTab === 'users' ? 'bg-white text-indigo-900' : 'text-indigo-100 hover:bg-indigo-800'}`}
            >
              Users & Access ({usersList.length})
            </button>
          )}
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 mt-6">
        {/* TAB 1: PROPOSALS LIST */}
        {activeTab === 'proposals' && (
          <div className="space-y-4">
            <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-200 grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
                <input
                  type="text"
                  placeholder="Search presenter, topic, branch..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <select value={filterDay} onChange={e => setFilterDay(e.target.value)} className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm">
                <option value="All">All 3 Samagam Days</option>
                {EVENT_DAYS.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
              <select value={filterSector} onChange={e => setFilterSector(e.target.value)} className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm">
                {sectors.map(s => <option key={s} value={s}>{s === 'All' ? 'All Sectors' : s}</option>)}
              </select>
              <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)} className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm">
                <option value="All">All Progress Statuses</option>
                <option value="Pending Audio V1">Pending Audio V1</option>
                <option value="Awaiting Reviewers">Awaiting Reviewers</option>
                <option value="Awaiting Updated Audio V2">Awaiting Updated Audio V2</option>
                <option value="Ready for Final Decision">Ready for Final Decision</option>
                <option value="Approved & Ready">Approved & Ready</option>
              </select>
            </div>

            {filteredProposals.length === 0 ? (
              <div className="bg-white p-10 rounded-2xl text-center border border-slate-200 text-slate-500">
                No proposals found for your assigned access or filter.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredProposals.map(p => {
                  const badge = getTimelineBadge(p);
                  return (
                    <div key={p.id} className="bg-white p-5 rounded-2xl shadow-sm border border-slate-200 flex flex-col justify-between gap-4">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-semibold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-lg">
                            #{p.sr_no} • {p.event_day}
                          </span>
                          <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${badge.color}`}>
                            {badge.label}
                          </span>
                        </div>
                        <h3 className="text-base font-bold text-slate-900 mt-2">{p.item_title}</h3>
                        <p className="text-sm text-slate-600 mt-0.5">
                          <strong>{p.primary_presenter}</strong> • {p.item_type} ({p.language}, {p.duration_mm_ss})
                        </p>
                        <p className="text-xs text-slate-500 mt-1">
                          Sector: <strong>{p.sector}</strong> | Branch: <strong>{p.branch}</strong>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                        <div className="flex items-center gap-3 text-xs">
                          {p.audio_v1_url ? (
                            <a href={p.audio_v1_url} target="_blank" rel="noreferrer" className="text-indigo-700 font-semibold underline">
                              Audio V1
                            </a>
                          ) : (
                            <span className="text-rose-600">No Audio V1</span>
                          )}
                          {p.audio_v2_url && (
                            <a href={p.audio_v2_url} target="_blank" rel="noreferrer" className="text-emerald-700 font-semibold underline">
                              Audio V2
                            </a>
                          )}
                          {p.overall_rating > 0 && (
                            <span className="font-bold text-slate-800">Rating: {p.overall_rating}/5</span>
                          )}
                        </div>
                        <button
                          onClick={() => setSelectedProposal(p)}
                          className="px-4 py-2 bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold rounded-xl"
                        >
                          {profile.role === 'Reviewer' ? 'Add My Review' : 'Open / Update'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: LIVE SECTOR, BRANCH & DAY COUNTS */}
        {activeTab === 'counts' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
              <h2 className="text-base font-bold text-slate-900 mb-4">3 Days Samagam Schedule Counts</h2>
              <div className="space-y-2">
                {EVENT_DAYS.map(day => {
                  const count = proposals.filter(p => p.event_day === day).length;
                  const approved = proposals.filter(p => p.event_day === day && p.final_decision === 'Yes').length;
                  return (
                    <div key={day} className="flex items-center justify-between p-3 rounded-xl bg-slate-50 text-sm">
                      <span className="font-medium text-slate-800">{day}</span>
                      <span className="text-xs font-semibold text-indigo-800 bg-indigo-100 px-2.5 py-1 rounded-lg">
                        {count} Total ({approved} Approved)
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
              <h2 className="text-base font-bold text-slate-900 mb-4">Sector & Item Type Summary</h2>
              <div className="space-y-2">
                {sectors.filter(s => s !== 'All').map(sec => {
                  const secItems = proposals.filter(p => p.sector === sec);
                  const speeches = secItems.filter(p => p.item_type === 'Speech').length;
                  const songs = secItems.filter(p => p.item_type === 'Group Song').length;
                  const others = secItems.length - speeches - songs;
                  return (
                    <div key={sec} className="flex items-center justify-between p-3 rounded-xl bg-slate-50 text-sm">
                      <span className="font-bold text-slate-800">{sec}</span>
                      <span className="text-xs text-slate-600">
                        Speeches: <strong>{speeches}</strong> | Songs: <strong>{songs}</strong> | Other: <strong>{others}</strong> | Total: <strong>{secItems.length}</strong>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: TIMELINES */}
        {activeTab === 'timelines' && (
          <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
            <h2 className="text-lg font-bold text-slate-900 mb-4">60th Maharashtra Sant Samagam 2027 - Milestone Timelines</h2>
            <div className="divide-y divide-slate-100">
              {milestones.map(m => (
                <div key={m.id} className="py-3 flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-slate-900 text-sm">{m.stage_name}</p>
                    <p className="text-xs text-slate-500">Responsible: {m.owner_role}</p>
                  </div>
                  <span className="px-3 py-1 bg-indigo-50 text-indigo-800 font-semibold text-xs rounded-lg">
                    Due: {m.due_date}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 4: GRAND ADMIN - ADD, EDIT, DELETE USERS & SHARE LINK */}
        {activeTab === 'users' && isGrandAdmin && (
          <div className="space-y-6">
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
              <h2 className="text-lg font-bold text-slate-900 mb-1">Grant User Access & Share Portal Link</h2>
              <p className="text-xs text-slate-500 mb-4">
                Add a user's Gmail address below, or use <strong>Edit</strong> / <strong>Delete</strong> in the table below to rename users, update emails, change roles, or revoke access.
              </p>
              <form onSubmit={handleAddUserAndSendEmail} className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <input
                  type="text"
                  required
                  placeholder="Full Name (e.g., Rev. Rajesh Ji)"
                  value={newUserForm.full_name}
                  onChange={e => setNewUserForm({ ...newUserForm, full_name: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
                <input
                  type="email"
                  required
                  placeholder="User Gmail (e.g., user@gmail.com)"
                  value={newUserForm.email}
                  onChange={e => setNewUserForm({ ...newUserForm, email: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
                <select
                  value={newUserForm.role}
                  onChange={e => setNewUserForm({ ...newUserForm, role: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium"
                >
                  {ROLES.map(r => <option key={r} value={r}>{r}</option>)}
                </select>

                {(newUserForm.role === 'Sector Admin' || newUserForm.role === 'Branch Admin') && (
                  <input
                    type="text"
                    required
                    placeholder="Assigned Sector (e.g., Pune City)"
                    value={newUserForm.assigned_sector}
                    onChange={e => setNewUserForm({ ...newUserForm, assigned_sector: e.target.value })}
                    className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                )}

                {newUserForm.role === 'Branch Admin' && (
                  <input
                    type="text"
                    required
                    placeholder="Assigned Branch (e.g., Hadapsar)"
                    value={newUserForm.assigned_branch}
                    onChange={e => setNewUserForm({ ...newUserForm, assigned_branch: e.target.value })}
                    className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                )}

                <button
                  type="submit"
                  className="px-5 py-2.5 bg-indigo-700 hover:bg-indigo-800 text-white font-semibold rounded-xl text-sm flex items-center justify-center gap-2"
                >
                  <Send className="w-4 h-4" /> Grant Access
                </button>
              </form>
              {inviteMessage && (
                <div className="mt-4 p-3 rounded-xl bg-emerald-50 text-emerald-900 text-sm border border-emerald-200">
                  {inviteMessage}
                </div>
              )}

              {/* Bulk CSV Migration Helper */}
              <div className="mt-6 pt-5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-slate-800">Migrate Existing Google Sheet Proposals (CSV)</p>
                  <p className="text-xs text-slate-500">Upload a CSV with columns: Event Day, Language, Sector, Branch, Item Type, Title, Presenter, Contact, Duration, Audio V1 URL</p>
                </div>
                <label className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold cursor-pointer flex items-center gap-1.5">
                  <Upload className="w-4 h-4" /> Upload CSV Rows
                  <input type="file" accept=".csv" onChange={handleCSVImport} className="hidden" />
                </label>
              </div>
            </div>

            {/* Active Users Table with Edit, Delete, and Copy WhatsApp Invite */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-100 text-slate-700 text-xs uppercase">
                  <tr>
                    <th className="p-3.5">Name</th>
                    <th className="p-3.5">Email</th>
                    <th className="p-3.5">Role</th>
                    <th className="p-3.5">Sector / Branch Scope</th>
                    <th className="p-3.5">Status</th>
                    <th className="p-3.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {usersList.map(u => (
                    <tr key={u.email}>
                      <td className="p-3.5 font-semibold">{u.full_name}</td>
                      <td className="p-3.5 text-slate-600">{u.email}</td>
                      <td className="p-3.5">
                        <span className="px-2.5 py-1 bg-indigo-50 text-indigo-800 rounded-lg text-xs font-semibold">
                          {u.role}
                        </span>
                      </td>
                      <td className="p-3.5 text-slate-600">{u.assigned_sector} / {u.assigned_branch}</td>
                      <td className="p-3.5">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${u.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}>
                          {u.active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="p-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => copyWhatsAppInvite(u)}
                            className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-xs font-semibold flex items-center gap-1"
                            title="Copy WhatsApp Invite Message"
                          >
                            {copiedWhatsApp === u.email ? <><Check className="w-3.5 h-3.5" /> Copied</> : <><Copy className="w-3.5 h-3.5" /> Invite</>}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingUser({ ...u, original_email: u.email })}
                            className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-lg text-xs font-semibold flex items-center gap-1"
                            title="Edit Name, Email, Role, or Sector/Branch"
                          >
                            <Pencil className="w-3.5 h-3.5" /> Edit
                          </button>
                          {u.email.toLowerCase() !== session.user.email.toLowerCase() && (
                            <button
                              type="button"
                              onClick={() => handleDeleteUser(u)}
                              className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-semibold flex items-center gap-1"
                              title="Delete User Access"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Delete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {/* MODAL: EDIT USER ACCESS */}
      {editingUser && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex justify-between items-center">
              <h2 className="text-lg font-bold text-slate-900">Edit User Access</h2>
              <button onClick={() => setEditingUser(null)} className="text-slate-400 hover:text-slate-700 font-bold">✕</button>
            </div>
            <form onSubmit={handleSaveEditedUser} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-600">Full Name</label>
                <input
                  type="text"
                  required
                  value={editingUser.full_name}
                  onChange={e => setEditingUser({ ...editingUser, full_name: e.target.value })}
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-sm mt-1"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">Email Address</label>
                <input
                  type="email"
                  required
                  value={editingUser.email}
                  onChange={e => setEditingUser({ ...editingUser, email: e.target.value })}
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-sm mt-1"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">Role</label>
                <select
                  value={editingUser.role}
                  onChange={e => setEditingUser({ ...editingUser, role: e.target.value })}
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-sm mt-1 font-medium"
                >
                  {ROLES.map(r => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>
              {(editingUser.role === 'Sector Admin' || editingUser.role === 'Branch Admin') && (
                <div>
                  <label className="text-xs font-semibold text-slate-600">Assigned Sector</label>
                  <input
                    type="text"
                    required
                    value={editingUser.assigned_sector === 'All' ? '' : editingUser.assigned_sector}
                    onChange={e => setEditingUser({ ...editingUser, assigned_sector: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-sm mt-1"
                  />
                </div>
              )}
              {editingUser.role === 'Branch Admin' && (
                <div>
                  <label className="text-xs font-semibold text-slate-600">Assigned Branch</label>
                  <input
                    type="text"
                    required
                    value={editingUser.assigned_branch === 'All' ? '' : editingUser.assigned_branch}
                    onChange={e => setEditingUser({ ...editingUser, assigned_branch: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-sm mt-1"
                  />
                </div>
              )}
              <div className="flex items-center gap-2 pt-1">
                <input
                  id="edit-user-active"
                  type="checkbox"
                  checked={editingUser.active}
                  onChange={e => setEditingUser({ ...editingUser, active: e.target.checked })}
                  className="w-4 h-4 rounded border-slate-300 text-indigo-700"
                />
                <label htmlFor="edit-user-active" className="text-sm text-slate-700 font-medium">
                  Active (User can sign in)
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t">
                <button type="button" onClick={() => setEditingUser(null)} className="px-4 py-2 rounded-xl border text-sm">
                  Cancel
                </button>
                <button type="submit" className="px-5 py-2 bg-indigo-700 hover:bg-indigo-800 text-white font-semibold rounded-xl text-sm">
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 1: ADD NEW PROPOSAL */}
      {showNewProposalModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 space-y-4 my-8">
            <h2 className="text-lg font-bold text-slate-900">Submit New Samagam 2027 Proposal</h2>
            <form onSubmit={handleCreateProposal} className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-600">Event Day / Session</label>
                  <select
                    value={newProposalForm.event_day}
                    onChange={e => setNewProposalForm({ ...newProposalForm, event_day: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-sm"
                  >
                    {EVENT_DAYS.map(d => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Language</label>
                  <select
                    value={newProposalForm.language}
                    onChange={e => setNewProposalForm({ ...newProposalForm, language: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-sm"
                  >
                    {LANGUAGES.map(l => <option key={l} value={l}>{l}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Sector</label>
                  <input
                    type="text"
                    required
                    disabled={profile.role === 'Sector Admin' || profile.role === 'Branch Admin'}
                    value={newProposalForm.sector}
                    onChange={e => setNewProposalForm({ ...newProposalForm, sector: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-sm disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Branch</label>
                  <input
                    type="text"
                    required
                    disabled={profile.role === 'Branch Admin'}
                    value={newProposalForm.branch}
                    onChange={e => setNewProposalForm({ ...newProposalForm, branch: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-sm disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Item Type</label>
                  <select
                    value={newProposalForm.item_type}
                    onChange={e => setNewProposalForm({ ...newProposalForm, item_type: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-sm"
                  >
                    {ITEM_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Duration (MM:SS)</label>
                  <input
                    type="text"
                    required
                    value={newProposalForm.duration_mm_ss}
                    onChange={e => setNewProposalForm({ ...newProposalForm, duration_mm_ss: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-600">Speech Topic / Song Title</label>
                <input
                  type="text"
                  required
                  value={newProposalForm.item_title}
                  onChange={e => setNewProposalForm({ ...newProposalForm, item_title: e.target.value })}
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-600">Primary Presenter Name</label>
                  <input
                    type="text"
                    required
                    value={newProposalForm.primary_presenter}
                    onChange={e => setNewProposalForm({ ...newProposalForm, primary_presenter: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Presenter Contact Number</label>
                  <input
                    type="text"
                    value={newProposalForm.presenter_contact}
                    onChange={e => setNewProposalForm({ ...newProposalForm, presenter_contact: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-600">Audio File Link (Version 1 - Google Drive Link)</label>
                <input
                  type="url"
                  placeholder="https://drive.google.com/..."
                  value={newProposalForm.audio_v1_url}
                  onChange={e => setNewProposalForm({ ...newProposalForm, audio_v1_url: e.target.value })}
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <button type="button" onClick={() => setShowNewProposalModal(false)} className="px-4 py-2 rounded-xl border text-sm">
                  Cancel
                </button>
                <button type="submit" className="px-5 py-2 bg-indigo-700 text-white font-semibold rounded-xl text-sm">
                  Save Proposal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: EDIT / REVIEW PROPOSAL */}
      {selectedProposal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 space-y-4 my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-start">
              <div>
                <span className="text-xs font-semibold text-indigo-700">{selectedProposal.sector} • {selectedProposal.branch}</span>
                <h2 className="text-lg font-bold text-slate-900">{selectedProposal.item_title}</h2>
                <p className="text-xs text-slate-600">Presenter: {selectedProposal.primary_presenter} ({selectedProposal.item_type}, {selectedProposal.duration_mm_ss})</p>
              </div>
              <button onClick={() => setSelectedProposal(null)} className="text-slate-400 hover:text-slate-700 font-bold">✕</button>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <p className="text-xs font-bold uppercase text-slate-600">Audio Submissions</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-600">Audio Version 1 URL</label>
                  <input
                    type="url"
                    disabled={profile.role === 'Reviewer'}
                    value={selectedProposal.audio_v1_url || ''}
                    onChange={e => setSelectedProposal({ ...selectedProposal, audio_v1_url: e.target.value })}
                    className="w-full p-2 rounded-lg border text-xs disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-emerald-700">Updated Audio Version 2 URL (After Feedback)</label>
                  <input
                    type="url"
                    disabled={profile.role === 'Reviewer'}
                    value={selectedProposal.audio_v2_url || ''}
                    onChange={e => setSelectedProposal({ ...selectedProposal, audio_v2_url: e.target.value })}
                    className="w-full p-2 rounded-lg border border-emerald-300 text-xs disabled:bg-slate-100"
                  />
                </div>
              </div>
            </div>

            {isGrandAdmin && (
              <div className="p-4 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-3">
                <p className="text-xs font-bold uppercase text-indigo-900">Grand Admin Controls (Assign Reviewers & Schedule)</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold">Event Day / Session</label>
                    <select
                      value={selectedProposal.event_day}
                      onChange={e => setSelectedProposal({ ...selectedProposal, event_day: e.target.value })}
                      className="w-full p-2 rounded-lg border text-xs bg-white"
                    >
                      {EVENT_DAYS.map(d => <option key={d} value={d}>{d}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-semibold">Final Decision</label>
                    <select
                      value={selectedProposal.final_decision || 'Pending'}
                      onChange={e => setSelectedProposal({ ...selectedProposal, final_decision: e.target.value })}
                      className="w-full p-2 rounded-lg border text-xs bg-white font-bold"
                    >
                      <option value="Pending">Pending</option>
                      <option value="Yes">Yes (Selected)</option>
                      <option value="Reserve">Reserve</option>
                      <option value="No">No</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  {[1, 2, 3].map(num => (
                    <div key={num} className="bg-white p-2.5 rounded-lg border space-y-1.5">
                      <p className="text-xs font-bold text-slate-700">Reviewer {num}</p>
                      <input
                        type="text"
                        placeholder="Reviewer Name"
                        value={selectedProposal[`reviewer_${num}_name`] || ''}
                        onChange={e => setSelectedProposal({ ...selectedProposal, [`reviewer_${num}_name`]: e.target.value })}
                        className="w-full p-1.5 rounded border text-xs"
                      />
                      <input
                        type="email"
                        placeholder="Reviewer Email"
                        value={selectedProposal[`reviewer_${num}_email`] || ''}
                        onChange={e => setSelectedProposal({ ...selectedProposal, [`reviewer_${num}_email`]: e.target.value })}
                        className="w-full p-1.5 rounded border text-xs"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-3">
              <p className="text-xs font-bold uppercase text-slate-600">Reviewer Feedback (1, 2 & 3)</p>
              {[1, 2, 3].map(num => {
                const assignedEmail = (selectedProposal[`reviewer_${num}_email`] || '').toLowerCase();
                const isMyReviewSlot = isGrandAdmin || assignedEmail === session.user.email.toLowerCase();
                return (
                  <div key={num} className="p-3 rounded-xl border border-slate-200 space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="font-bold text-slate-800">
                        Reviewer {num}: {selectedProposal[`reviewer_${num}_name`] || 'Unassigned'}
                      </span>
                      {isMyReviewSlot && <span className="text-emerald-700 font-semibold">Editable by you</span>}
                    </div>
                    <textarea
                      rows={2}
                      disabled={!isMyReviewSlot}
                      placeholder={isMyReviewSlot ? 'Write clear, helpful feedback for the speaker/singer...' : 'No feedback added yet'}
                      value={selectedProposal[`feedback_r${num}`] || ''}
                      onChange={e => setSelectedProposal({ ...selectedProposal, [`feedback_r${num}`]: e.target.value })}
                      className="w-full p-2 rounded-lg border text-xs disabled:bg-slate-50"
                    />
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <button onClick={() => setSelectedProposal(null)} className="px-4 py-2 rounded-xl border text-sm">
                Close
              </button>
              <button
                onClick={() => handleUpdateProposal(selectedProposal)}
                className="px-5 py-2 bg-indigo-700 hover:bg-indigo-800 text-white font-semibold rounded-xl text-sm"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
