import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  PhoneCall,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { PREPAREDNESS_GUIDES, REGION_PROFILES } from '../data/safetyData';
import type {
  EmergencyContact,
  FamilySafetyCard,
  RegionCode,
} from '../types/safety';

export type DirectoryTab = 'numbers' | 'guides' | 'plan';

interface DirectoryPageProps {
  activeTab: DirectoryTab;
  onTabChange: (tab: DirectoryTab) => void;
  regionCode: RegionCode;
  onRegionChange: (code: RegionCode) => void;
  checkedItemIds: string[];
  onToggleChecklistItem: (id: string) => void;
  onResetChecklist: (ids: string[]) => void;
  contacts: EmergencyContact[];
  onAddContact: (contact: EmergencyContact) => void;
  onDeleteContact: (id: string) => void;
  familyCard: FamilySafetyCard;
  onSaveFamilyCard: (card: FamilySafetyCard) => void;
  onNotify: (text: string, tone?: 'neutral' | 'success' | 'urgent') => void;
}

export function DirectoryPage({
  activeTab,
  onTabChange,
  regionCode,
  onRegionChange,
  checkedItemIds,
  onToggleChecklistItem,
  onResetChecklist,
  contacts,
  onAddContact,
  onDeleteContact,
  familyCard,
  onSaveFamilyCard,
  onNotify,
}: DirectoryPageProps) {
  const region = REGION_PROFILES[regionCode];
  const [dirSearch, setDirSearch] = useState('');
  const [dirCategory, setDirCategory] = useState<string>('All');
  const [selectedGuideId, setSelectedGuideId] = useState(PREPAREDNESS_GUIDES[0].id);

  // Add contact form
  const [contactName, setContactName] = useState('');
  const [contactRel, setContactRel] = useState('Family');
  const [contactPhone, setContactPhone] = useState('');
  const [contactNotes, setContactNotes] = useState('');
  const [contactError, setContactError] = useState('');

  // Local draft of family card
  const [cardDraft, setCardDraft] = useState<FamilySafetyCard>(familyCard);

  const filteredNumbers = useMemo(() => {
    const q = dirSearch.trim().toLowerCase();
    return region.numbers.filter((item) => {
      if (dirCategory !== 'All' && item.category !== dirCategory) return false;
      if (
        q &&
        !item.service.toLowerCase().includes(q) &&
        !item.number.toLowerCase().includes(q) &&
        !item.description.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [region.numbers, dirSearch, dirCategory]);

  const activeGuide =
    PREPAREDNESS_GUIDES.find((g) => g.id === selectedGuideId) ?? PREPAREDNESS_GUIDES[0];

  const copyText = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      onNotify(`${label} copied.`, 'success');
    } catch {
      onNotify(`${label}: ${value}`);
    }
  };

  const handleAddContact = (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactName.trim() || !contactPhone.trim()) {
      setContactError('Name and phone number are required.');
      return;
    }
    setContactError('');
    onAddContact({
      id: `c-${Date.now()}`,
      name: contactName.trim(),
      relationship: contactRel.trim() || 'Contact',
      phone: contactPhone.trim(),
      notes: contactNotes.trim() || undefined,
    });
    setContactName('');
    setContactPhone('');
    setContactNotes('');
    onNotify('Emergency contact saved locally.', 'success');
  };

  const handleSaveCard = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveFamilyCard(cardDraft);
    onNotify('Family safety card updated.', 'success');
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold text-blue-700">Emergency Resources</p>
          <h1 className="font-display mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Directory, Guides & Safety Plan
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base">
            Verified emergency helplines, interactive preparedness checklists, and your
            printable household safety plan.
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-1 self-start rounded-lg bg-slate-100 p-1 sm:self-auto">
          <button
            type="button"
            onClick={() => onTabChange('numbers')}
            className={`cursor-pointer whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
              activeTab === 'numbers'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Emergency Numbers
          </button>
          <button
            type="button"
            onClick={() => onTabChange('guides')}
            className={`cursor-pointer whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
              activeTab === 'guides'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Checklists
          </button>
          <button
            type="button"
            onClick={() => onTabChange('plan')}
            className={`cursor-pointer whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
              activeTab === 'plan'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Family Plan
          </button>
        </div>
      </div>

      {/* Tab 1: Emergency Numbers */}
      {activeTab === 'numbers' && (
        <div className="mt-8 space-y-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(Object.keys(REGION_PROFILES) as RegionCode[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => {
                    onRegionChange(code);
                    setDirCategory('All');
                  }}
                  className={`cursor-pointer whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    regionCode === code
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {REGION_PROFILES[code].label}
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={dirSearch}
                  onChange={(e) => setDirSearch(e.target.value)}
                  placeholder="Search service or number"
                  aria-label="Search emergency directory"
                  className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>

              <select
                value={dirCategory}
                onChange={(e) => setDirCategory(e.target.value)}
                aria-label="Filter by helpline category"
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-700 focus:outline-none"
              >
                <option value="All">All Categories</option>
                <option value="Core Emergency">Core Emergency</option>
                <option value="Medical & Health">Medical & Health</option>
                <option value="Utilities">Utilities</option>
                <option value="Community Support">Community Support</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-5 py-3.5">Service</th>
                  <th className="px-5 py-3.5">Category</th>
                  <th className="px-5 py-3.5">Hours</th>
                  <th className="px-5 py-3.5 text-right">Number</th>
                  <th className="px-5 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredNumbers.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-4">
                      <p className="font-semibold text-slate-900">{item.service}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{item.description}</p>
                    </td>
                    <td className="px-5 py-4 text-xs text-slate-600 whitespace-nowrap">
                      {item.category}
                    </td>
                    <td className="px-5 py-4 text-xs text-slate-500 whitespace-nowrap">
                      {item.hours}
                    </td>
                    <td className="px-5 py-4 text-right font-mono text-base font-bold text-slate-900 tabular-nums whitespace-nowrap">
                      {item.number}
                    </td>
                    <td className="px-5 py-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => copyText(item.service, item.number)}
                          aria-label={`Copy ${item.service} number`}
                          className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          Copy
                        </button>
                        <a
                          href={`tel:${item.number.replace(/\s+/g, '')}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 hover:underline"
                        >
                          <PhoneCall className="h-3.5 w-3.5" />
                          Call
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredNumbers.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-sm text-slate-500">
                      No emergency services matched your search.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Preparedness Checklists */}
      {activeTab === 'guides' && (
        <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-4">
            {PREPAREDNESS_GUIDES.map((guide) => {
              const done = guide.checklist.filter((c) => checkedItemIds.includes(c.id)).length;
              const isSelected = activeGuide.id === guide.id;
              return (
                <button
                  key={guide.id}
                  type="button"
                  onClick={() => setSelectedGuideId(guide.id)}
                  className={`block w-full cursor-pointer rounded-xl border p-4 text-left transition-colors ${
                    isSelected
                      ? 'border-slate-900 bg-white shadow-sm'
                      : 'border-slate-200 bg-white/70 hover:border-slate-300 hover:bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span>{guide.category}</span>
                    <span className="font-mono tabular-nums">
                      {done}/{guide.checklist.length}
                    </span>
                  </div>
                  <p className="font-display mt-1.5 text-base font-bold text-slate-900">
                    {guide.title}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">{guide.readTime}</p>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-8">
            <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
                <div>
                  <p className="text-xs font-semibold text-blue-700">{activeGuide.category}</p>
                  <h2 className="font-display mt-1 text-2xl font-bold text-slate-900">
                    {activeGuide.title}
                  </h2>
                  <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
                    {activeGuide.summary}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onResetChecklist(activeGuide.checklist.map((i) => i.id))}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Checklist
                </button>
              </div>

              {/* Action Steps */}
              <div className="mt-6">
                <h3 className="text-xs font-semibold text-slate-900">Key Safety Steps</h3>
                <ol className="mt-3 space-y-2.5 text-sm text-slate-700">
                  {activeGuide.steps.map((step, i) => (
                    <li key={i} className="flex items-start gap-3">
                      <span className="mt-0.5 font-mono text-xs font-semibold text-slate-400 tabular-nums">
                        0{i + 1}
                      </span>
                      <span className="leading-relaxed">{step}</span>
                    </li>
                  ))}
                </ol>
              </div>

              {/* Interactive Checklist */}
              <div className="mt-8 border-t border-slate-200 pt-6">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Interactive Readiness Checklist
                  </h3>
                  <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums">
                    {
                      activeGuide.checklist.filter((c) => checkedItemIds.includes(c.id))
                        .length
                    }{' '}
                    of {activeGuide.checklist.length} ready
                  </span>
                </div>

                <ul className="mt-4 divide-y divide-slate-100">
                  {activeGuide.checklist.map((item) => {
                    const checked = checkedItemIds.includes(item.id);
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => onToggleChecklistItem(item.id)}
                          className="flex w-full cursor-pointer items-start gap-3 py-3 text-left transition-colors hover:bg-slate-50/70"
                        >
                          <span
                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
                              checked
                                ? 'border-emerald-700 bg-emerald-700 text-white'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            {checked && <Check className="h-3.5 w-3.5" />}
                          </span>
                          <div>
                            <span
                              className={`block text-sm font-medium ${
                                checked ? 'text-slate-400 line-through' : 'text-slate-900'
                              }`}
                            >
                              {item.text}
                            </span>
                            {item.note && (
                              <span className="block text-xs text-slate-500">{item.note}</span>
                            )}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Family Safety Plan & Contacts */}
      {activeTab === 'plan' && (
        <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Personal Contacts CRUD */}
          <div className="space-y-6 lg:col-span-6">
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <h2 className="font-display text-xl font-bold text-slate-900">
                Trusted Emergency Contacts
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                These contacts also appear inside the Emergency SOS panel for quick calling.
              </p>

              <ul className="mt-5 divide-y divide-slate-100 border-y border-slate-100">
                {contacts.map((c) => (
                  <li key={c.id} className="flex items-start justify-between gap-4 py-3.5">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900">{c.name}</p>
                      <p className="text-xs text-slate-500">
                        {c.relationship}
                        {c.notes ? ` · ${c.notes}` : ''}
                      </p>
                      <a
                        href={`tel:${c.phone.replace(/\s+/g, '')}`}
                        className="mt-1 inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-blue-700 tabular-nums hover:underline"
                      >
                        <PhoneCall className="h-3 w-3" />
                        {c.phone}
                      </a>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteContact(c.id)}
                      aria-label={`Remove ${c.name}`}
                      className="no-print shrink-0 cursor-pointer rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
                {contacts.length === 0 && (
                  <li className="py-5 text-xs text-slate-500">
                    No emergency contacts saved yet. Add one below.
                  </li>
                )}
              </ul>

              <form onSubmit={handleAddContact} className="no-print mt-5 space-y-3" noValidate>
                <h3 className="text-xs font-semibold text-slate-900">Add New Contact</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    type="text"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="Full name *"
                    aria-label="Contact full name"
                    className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={contactRel}
                    onChange={(e) => setContactRel(e.target.value)}
                    placeholder="Relationship (e.g., Sister)"
                    aria-label="Contact relationship"
                    className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <input
                  type="tel"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="Phone number *"
                  aria-label="Contact phone number"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
                <input
                  type="text"
                  value={contactNotes}
                  onChange={(e) => setContactNotes(e.target.value)}
                  placeholder="Optional note (e.g., Lives two blocks away)"
                  aria-label="Contact note"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
                {contactError && (
                  <p className="text-xs font-medium text-red-700" role="alert">
                    {contactError}
                  </p>
                )}
                <button
                  type="submit"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Contact
                </button>
              </form>
            </div>
          </div>

          {/* Printable Household Safety Card */}
          <div className="lg:col-span-6">
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl font-bold text-slate-900">
                    Household Safety Card
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Keep key medical details and evacuation meeting points printable for your
                    emergency bag.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="no-print inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Card
                </button>
              </div>

              <form onSubmit={handleSaveCard} className="mt-5 space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="card-name"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Primary Household Name
                    </label>
                    <input
                      id="card-name"
                      type="text"
                      value={cardDraft.fullName}
                      onChange={(e) =>
                        setCardDraft((prev) => ({ ...prev, fullName: e.target.value }))
                      }
                      placeholder="Full name"
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="card-blood"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Blood Group
                    </label>
                    <input
                      id="card-blood"
                      type="text"
                      value={cardDraft.bloodGroup}
                      onChange={(e) =>
                        setCardDraft((prev) => ({ ...prev, bloodGroup: e.target.value }))
                      }
                      placeholder="e.g., O+"
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="card-allergies"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Known Allergies
                    </label>
                    <input
                      id="card-allergies"
                      type="text"
                      value={cardDraft.allergies}
                      onChange={(e) =>
                        setCardDraft((prev) => ({ ...prev, allergies: e.target.value }))
                      }
                      placeholder="None / Medications / Food"
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="card-medical"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Medical Conditions
                    </label>
                    <input
                      id="card-medical"
                      type="text"
                      value={cardDraft.medicalConditions}
                      onChange={(e) =>
                        setCardDraft((prev) => ({
                          ...prev,
                          medicalConditions: e.target.value,
                        }))
                      }
                      placeholder="Optional"
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="card-address"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Home Address
                  </label>
                  <input
                    id="card-address"
                    type="text"
                    value={cardDraft.homeAddress}
                    onChange={(e) =>
                      setCardDraft((prev) => ({ ...prev, homeAddress: e.target.value }))
                    }
                    placeholder="Street, sector / block, city"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="card-meeting"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Safe Meeting Point (Outside Home)
                  </label>
                  <input
                    id="card-meeting"
                    type="text"
                    value={cardDraft.meetingPoint}
                    onChange={(e) =>
                      setCardDraft((prev) => ({ ...prev, meetingPoint: e.target.value }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="card-out"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Out-of-City Relative Contact
                  </label>
                  <input
                    id="card-out"
                    type="text"
                    value={cardDraft.outOfAreaContact}
                    onChange={(e) =>
                      setCardDraft((prev) => ({ ...prev, outOfAreaContact: e.target.value }))
                    }
                    placeholder="Name & phone number"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>

                <div className="no-print flex items-center justify-between pt-2">
                  <span className="text-xs text-slate-500">Stored only on this device.</span>
                  <button
                    type="submit"
                    className="cursor-pointer rounded-md bg-slate-900 px-5 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                  >
                    Save Safety Card
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
