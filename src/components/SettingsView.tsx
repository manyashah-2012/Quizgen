import { useState, type FormEvent } from 'react';
import { Download, KeyRound, Lock, LogOut, Save } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { Difficulty, UserProfile } from '../shared/types';
import { UserAvatar, type ToastType } from './BrandMark';

const ACCENT_OPTIONS = [
  '#14B8A6',
  '#38BDF8',
  '#22C55E',
  '#F59E0B',
  '#818CF8',
  '#FB7185',
];

export function SettingsView({
  user,
  onUserUpdated,
  onLogout,
  onNotify,
}: {
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onLogout: () => void;
  onNotify: (type: ToastType, text: string) => void;
}) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [bio, setBio] = useState(user.bio);
  const [avatarColor, setAvatarColor] = useState(user.avatarColor);
  const [defaultDifficulty, setDefaultDifficulty] = useState<Difficulty>(
    user.preferences.defaultDifficulty
  );
  const [defaultQuestionCount, setDefaultQuestionCount] = useState(
    user.preferences.defaultQuestionCount
  );
  const [defaultTimerSeconds, setDefaultTimerSeconds] = useState(
    user.preferences.defaultTimerSeconds
  );
  const [showExplanations, setShowExplanations] = useState(
    user.preferences.showExplanations
  );
  const [randomizeOrder, setRandomizeOrder] = useState(user.preferences.randomizeOrder);
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/settings/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName: displayName.trim(),
          bio: bio.trim(),
          avatarColor,
          preferences: {
            defaultDifficulty,
            defaultQuestionCount,
            defaultTimerSeconds,
            showExplanations,
            randomizeOrder,
            soundEffects: user.preferences.soundEffects,
          },
        }),
      });
      onUserUpdated(res.user);
      onNotify('success', 'Profile and quiz defaults saved.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not save settings.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setSavingPassword(true);
    try {
      await apiRequest('/api/settings/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      onNotify('success', 'Password updated successfully.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setSavingPassword(false);
    }
  }

  return (
    <div className="space-y-6 max-w-3xl animate-fade-in">
      <div>
        <h2 className="text-xl font-bold text-[#F8FAFC]">Settings</h2>
        <p className="mt-1 text-sm text-[#94A3B8]">
          Manage your profile, quiz defaults, account security, and private data exports.
        </p>
      </div>

      {/* Profile & Quiz Defaults */}
      <form
        onSubmit={handleSaveProfile}
        className="rounded-2xl bg-[#111C2E] border border-[#263449] p-6 space-y-6"
      >
        <div className="flex items-center gap-4">
          <UserAvatar name={displayName || user.displayName} color={avatarColor} size="lg" />
          <div className="space-y-2">
            <p className="text-sm font-medium text-[#F8FAFC]">Avatar Accent Color</p>
            <div className="flex items-center gap-2">
              {ACCENT_OPTIONS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setAvatarColor(hex)}
                  aria-label={`Select avatar color ${hex}`}
                  className={`w-6 h-6 rounded-full transition-transform ${
                    avatarColor === hex ? 'ring-2 ring-offset-2 ring-offset-[#111C2E] ring-[#F8FAFC] scale-110' : ''
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="settings-name" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Display Name
            </label>
            <input
              id="settings-name"
              type="text"
              required
              minLength={2}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] focus:outline-none focus:border-[#14B8A6]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Email Address
            </label>
            <input
              type="email"
              disabled
              value={user.email}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1220]/60 border border-[#263449] text-sm text-[#64748B]"
            />
          </div>
        </div>

        <div>
          <label htmlFor="settings-bio" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
            Short Bio (optional)
          </label>
          <input
            id="settings-bio"
            type="text"
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Student, educator, or trivia enthusiast"
            className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] focus:outline-none focus:border-[#14B8A6]"
          />
        </div>

        <div className="pt-4 border-t border-[#263449] space-y-4">
          <h3 className="text-sm font-semibold text-[#F8FAFC]">Default Quiz Preferences</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="pref-diff" className="block text-xs text-[#94A3B8] mb-1.5">
                Difficulty
              </label>
              <select
                id="pref-diff"
                value={defaultDifficulty}
                onChange={(e) => setDefaultDifficulty(e.target.value as Difficulty)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC]"
              >
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
                <option value="Mixed">Mixed</option>
              </select>
            </div>
            <div>
              <label htmlFor="pref-count" className="block text-xs text-[#94A3B8] mb-1.5">
                Question Count
              </label>
              <input
                id="pref-count"
                type="number"
                min={1}
                max={30}
                value={defaultQuestionCount}
                onChange={(e) => setDefaultQuestionCount(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-[#263449] text-sm font-mono tabular-nums text-[#F8FAFC]"
              />
            </div>
            <div>
              <label htmlFor="pref-timer" className="block text-xs text-[#94A3B8] mb-1.5">
                Timer (seconds)
              </label>
              <input
                id="pref-timer"
                type="number"
                min={0}
                max={3600}
                value={defaultTimerSeconds}
                onChange={(e) => setDefaultTimerSeconds(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-[#263449] text-sm font-mono tabular-nums text-[#F8FAFC]"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-6">
            <label className="inline-flex items-center gap-2 text-sm text-[#F8FAFC] cursor-pointer">
              <input
                type="checkbox"
                checked={showExplanations}
                onChange={(e) => setShowExplanations(e.target.checked)}
                className="w-4 h-4 accent-[#14B8A6]"
              />
              Show explanations by default
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-[#F8FAFC] cursor-pointer">
              <input
                type="checkbox"
                checked={randomizeOrder}
                onChange={(e) => setRandomizeOrder(e.target.checked)}
                className="w-4 h-4 accent-[#14B8A6]"
              />
              Randomize question order
            </label>
          </div>
        </div>

        <button
          type="submit"
          disabled={savingProfile}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] disabled:opacity-60 text-[#0B1220] text-sm font-semibold transition-colors"
        >
          <Save className="w-4 h-4" />
          {savingProfile ? 'Saving...' : 'Save Preferences'}
        </button>
      </form>

      {/* Password Update */}
      <form
        onSubmit={handleChangePassword}
        className="rounded-2xl bg-[#111C2E] border border-[#263449] p-6 space-y-4"
      >
        <h3 className="text-base font-semibold text-[#F8FAFC] flex items-center gap-2">
          <KeyRound className="w-4.5 h-4.5 text-[#38BDF8]" />
          Change Password
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <input
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current password"
            className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] focus:outline-none focus:border-[#38BDF8]"
          />
          <input
            type="password"
            required
            minLength={6}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New password (6+ chars)"
            className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] focus:outline-none focus:border-[#38BDF8]"
          />
        </div>
        <button
          type="submit"
          disabled={savingPassword}
          className="px-4 py-2 rounded-lg bg-[#1E293B] border border-[#263449] hover:border-[#38BDF8]/60 text-sm font-medium text-[#F8FAFC]"
        >
          {savingPassword ? 'Updating...' : 'Update Password'}
        </button>
      </form>

      {/* Privacy & Data */}
      <section className="rounded-2xl bg-[#111C2E] border border-[#263449] p-6 space-y-4">
        <div className="flex items-start gap-3">
          <Lock className="w-5 h-5 text-[#14B8A6] mt-0.5 shrink-0" />
          <div>
            <h3 className="text-base font-semibold text-[#F8FAFC]">Privacy & Your Data</h3>
            <p className="mt-1 text-sm text-[#94A3B8] leading-relaxed">
              Every quiz you create is isolated to your account and never appears in any public feed or marketplace. Export a full JSON backup of your quizzes and attempt history anytime.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <a
            href="/api/settings/export"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1E293B] border border-[#263449] hover:border-[#14B8A6] text-sm font-medium text-[#F8FAFC]"
          >
            <Download className="w-4 h-4 text-[#14B8A6]" />
            Export Private Data (JSON)
          </a>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#EF4444]/10 border border-[#EF4444]/30 hover:bg-[#EF4444]/20 text-sm font-medium text-[#EF4444]"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </section>
    </div>
  );
}
