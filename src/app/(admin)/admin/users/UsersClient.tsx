'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useToast } from '@/components/ui/use-toast';
import { useTranslations } from 'next-intl';
import { 
  Search, 
  UserPlus, 
  Edit2, 
  Trash2, 
  Mail, 
  Shield, 
  ShieldCheck, 
  Coins, 
  CheckCircle2, 
  XCircle,
  X,
  ChevronLeft,
  ChevronRight,
  MoreVertical
} from 'lucide-react';

type User = {
  id: string;
  email: string;
  name: string | null;
  role: 'USER' | 'BETA_TESTER' | 'ADMIN' | 'SHOP_OWNER';
  coins: number;
  emailVerified: boolean;
  createdAt: string | Date;
  updatedAt: string | Date;
  _count: {
    pulls: number;
    battlesCreated: number;
    battleParticipants: number;
  };
};

type Props = {
  initialUsers: User[];
  totalUsers: number;
};

export function UsersClient({ initialUsers, totalUsers }: Props) {
  const router = useRouter();
  const { addToast } = useToast();
  const [users, setUsers] = useState<User[]>(initialUsers);
  const [total, setTotal] = useState(totalUsers);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [roleFilter, setRoleFilter] = useState<string>('');
  const [verifiedFilter, setVerifiedFilter] = useState<string>('');
  
  // Modal states
  const [editUser, setEditUser] = useState<User | null>(null);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [deleteUser, setDeleteUser] = useState<User | null>(null);
  
  // Form states
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    role: 'USER' as 'USER' | 'BETA_TESTER' | 'ADMIN' | 'SHOP_OWNER',
    coins: 1000,
    emailVerified: true,
  });

  const limit = 20;
  const totalPages = Math.ceil(total / limit);

  const fetchUsers = async (newPage = page) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: newPage.toString(),
        limit: limit.toString(),
      });
      if (search) params.set('search', search);
      if (roleFilter) params.set('role', roleFilter);
      if (verifiedFilter) params.set('verified', verifiedFilter);

      const res = await fetch(`/api/admin/users?${params}`);
      const data = await res.json();

      if (res.ok) {
        setUsers(data.users);
        setTotal(data.pagination.total);
        setPage(newPage);
      }
    } catch (error) {
      console.error('Failed to fetch users:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    fetchUsers(1);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });

      const data = await res.json();

      if (!res.ok) {
        addToast({ title: 'Error', description: data.error, variant: 'destructive' });
        return;
      }

      addToast({ title: 'Success', description: 'User created successfully' });
      setCreateModalOpen(false);
      setFormData({ name: '', email: '', password: '', role: 'USER', coins: 1000, emailVerified: true });
      fetchUsers(1);
    } catch (error) {
      addToast({ title: 'Error', description: 'Failed to create user', variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUser) return;
    
    setLoading(true);
    try {
      const updateData: any = {
        name: formData.name,
        role: formData.role,
        coins: formData.coins,
        emailVerified: formData.emailVerified,
      };
      if (formData.password) {
        updateData.password = formData.password;
      }

      const res = await fetch(`/api/admin/users/${editUser.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updateData),
      });

      const data = await res.json();

      if (!res.ok) {
        addToast({ title: 'Error', description: data.error, variant: 'destructive' });
        return;
      }

      addToast({ title: 'Success', description: 'User updated successfully' });
      setEditUser(null);
      fetchUsers();
    } catch (error) {
      addToast({ title: 'Error', description: 'Failed to update user', variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteUser) return;
    
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/users/${deleteUser.id}`, {
        method: 'DELETE',
      });

      const data = await res.json();

      if (!res.ok) {
        addToast({ title: 'Error', description: data.error, variant: 'destructive' });
        return;
      }

      addToast({ title: 'Success', description: 'User deleted successfully' });
      setDeleteUser(null);
      fetchUsers();
    } catch (error) {
      addToast({ title: 'Error', description: 'Failed to delete user', variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async (userId: string) => {
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'resend-verification' }),
      });

      const data = await res.json();

      if (!res.ok) {
        addToast({ title: 'Error', description: data.error, variant: 'destructive' });
        return;
      }

      addToast({ title: 'Success', description: 'Verification email sent' });
    } catch (error) {
      addToast({ title: 'Error', description: 'Failed to send verification email', variant: 'destructive' });
    }
  };

  const openEditModal = (user: User) => {
    setFormData({
      name: user.name || '',
      email: user.email,
      password: '',
      role: user.role,
      coins: user.coins,
      emailVerified: user.emailVerified,
    });
    setEditUser(user);
  };

  return (
    <>
      {/* Stats Bar */}
      <div className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-2xl p-6 mb-8">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="text-center">
            <div className="text-2xl font-bold text-white">{total}</div>
            <div className="text-sm text-[#8888aa]">Total Users</div>
          </div>
          <div className="text-center">
            <div className="text-2xl font-bold text-[#E879F9]">
              {users.filter(u => u.emailVerified).length}
            </div>
            <div className="text-sm text-[#8888aa]">Verified</div>
          </div>
          <div className="text-center">
            <div className="text-2xl font-bold text-purple-400">
              {users.filter(u => u.role === 'ADMIN').length}
            </div>
            <div className="text-sm text-[#8888aa]">Admins</div>
          </div>
          <div className="text-center">
            <div className="text-2xl font-bold text-amber-400">
              {users.reduce((sum, u) => sum + u.coins, 0).toLocaleString()}
            </div>
            <div className="text-sm text-[#8888aa]">Total Coins</div>
          </div>
        </div>
      </div>

      {/* Search and Filters */}
      <div className="bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md rounded-xl p-4 mb-6">
        <form onSubmit={handleSearch} className="flex flex-wrap gap-4">
          <div className="flex-1 min-w-[200px]">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-500" />
              <input
                type="text"
                placeholder="Search by email or name..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-10 pr-4 py-2 bg-[#12123a] border border-[rgba(255,255,255,0.06)] rounded-lg text-white placeholder-gray-500 focus:border-[rgba(255,46,166,0.3)] focus:ring-1 focus:ring-[rgba(255,46,166,0.2)]"
              />
            </div>
          </div>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="px-4 py-2 bg-[#12123a] border border-[rgba(255,255,255,0.06)] rounded-lg text-white focus:border-[rgba(255,46,166,0.3)]"
          >
            <option value="">All Roles</option>
            <option value="USER">Users</option>
            <option value="BETA_TESTER">Beta tester</option>
            <option value="ADMIN">Admins</option>
            <option value="SHOP_OWNER">Shop Owners</option>
          </select>
          <select
            value={verifiedFilter}
            onChange={(e) => setVerifiedFilter(e.target.value)}
            className="px-4 py-2 bg-[#12123a] border border-[rgba(255,255,255,0.06)] rounded-lg text-white focus:border-[rgba(255,46,166,0.3)]"
          >
            <option value="">All Status</option>
            <option value="true">Verified</option>
            <option value="false">Unverified</option>
          </select>
          <button
            type="submit"
            className="px-6 py-2 bg-[#ff2ea6] hover:bg-[#E879F9] text-white rounded-lg transition-colors"
          >
            Search
          </button>
          <button
            type="button"
            onClick={() => setCreateModalOpen(true)}
            className="px-6 py-2 bg-gradient-to-r bg-[#ff2ea6] hover:bg-[#E879F9] text-white rounded-lg transition-colors flex items-center gap-2"
          >
            <UserPlus className="w-4 h-4" />
            Add User
          </button>
        </form>
      </div>

      {/* Users Table */}
      <div className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-[rgba(255,255,255,0.06)]">
                <th className="text-left p-4 text-[#8888aa] font-medium">User</th>
                <th className="text-left p-4 text-[#8888aa] font-medium">Role</th>
                <th className="text-left p-4 text-[#8888aa] font-medium">Status</th>
                <th className="text-right p-4 text-[#8888aa] font-medium">Coins</th>
                <th className="text-right p-4 text-[#8888aa] font-medium">Activity</th>
                <th className="text-right p-4 text-[#8888aa] font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id} className="border-b border-[rgba(255,255,255,0.06)] hover:bg-[#12123a]">
                  <td className="p-4">
                    <div>
                      <div className="text-white font-medium">{user.name || 'No name'}</div>
                      <div className="text-gray-500 text-sm">{user.email}</div>
                    </div>
                  </td>
                  <td className="p-4">
                    {user.role === 'ADMIN' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-purple-500/20 text-purple-400 text-xs font-medium">
                        <ShieldCheck className="w-3 h-3" />
                        Admin
                      </span>
                    ) : user.role === 'BETA_TESTER' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-cyan-500/20 text-cyan-300 text-xs font-medium">
                        <Shield className="w-3 h-3" />
                        Beta tester
                      </span>
                    ) : user.role === 'SHOP_OWNER' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[#ff2ea6]/20 text-[#E879F9] text-xs font-medium">
                        <Shield className="w-3 h-3" />
                        Shop Owner
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-gray-500/20 text-[#8888aa] text-xs font-medium">
                        <Shield className="w-3 h-3" />
                        User
                      </span>
                    )}
                  </td>
                  <td className="p-4">
                    {user.emailVerified ? (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[#ff2ea6]/20 text-[#E879F9] text-xs font-medium">
                        <CheckCircle2 className="w-3 h-3" />
                        Verified
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-amber-500/20 text-amber-400 text-xs font-medium">
                        <XCircle className="w-3 h-3" />
                        Unverified
                      </span>
                    )}
                  </td>
                  <td className="p-4 text-right">
                    <span className="text-amber-400 font-medium">{user.coins.toLocaleString()}</span>
                  </td>
                  <td className="p-4 text-right text-sm text-[#8888aa]">
                    {user._count.pulls} pulls • {user._count.battleParticipants} battles
                  </td>
                  <td className="p-4 text-right">
                    <div className="flex items-center justify-end gap-2">
                      {!user.emailVerified && (
                        <button
                          onClick={() => handleResendVerification(user.id)}
                          className="p-2 text-[#8888aa] hover:text-[#ff2ea6] transition-colors"
                          title="Resend verification email"
                        >
                          <Mail className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        onClick={() => openEditModal(user)}
                        className="p-2 text-[#8888aa] hover:text-white transition-colors"
                        title="Edit user"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => setDeleteUser(user)}
                        className="p-2 text-[#8888aa] hover:text-red-400 transition-colors"
                        title="Delete user"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between p-4 border-t border-[rgba(255,255,255,0.06)]">
            <div className="text-sm text-[#8888aa]">
              Showing {(page - 1) * limit + 1} - {Math.min(page * limit, total)} of {total}
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => fetchUsers(page - 1)}
                disabled={page === 1}
                className="p-2 rounded-lg bg-[#12123a] text-white disabled:opacity-50 disabled:cursor-not-allowed hover:bg-[#12123a]"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => fetchUsers(page + 1)}
                disabled={page === totalPages}
                className="p-2 rounded-lg bg-[#12123a] text-white disabled:opacity-50 disabled:cursor-not-allowed hover:bg-[#12123a]"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Create User Modal */}
      {createModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-2xl p-6 w-full max-w-md">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl font-bold text-white">Create User</h2>
              <button onClick={() => setCreateModalOpen(false)} className="text-[#8888aa] hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-[#f0f0f5] mb-1">Name</label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full px-4 py-2 bg-[#12123a] border border-[rgba(255,255,255,0.06)] rounded-lg text-white"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[#f0f0f5] mb-1">Email *</label>
                <input
                  type="email"
                  required
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className="w-full px-4 py-2 bg-[#12123a] border border-[rgba(255,255,255,0.06)] rounded-lg text-white"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[#f0f0f5] mb-1">Password *</label>
                <input
                  type="password"
                  required
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  className="w-full px-4 py-2 bg-[#12123a] border border-[rgba(255,255,255,0.06)] rounded-lg text-white"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-[#f0f0f5] mb-1">Role</label>
                  <select
                    value={formData.role}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        role: e.target.value as 'USER' | 'BETA_TESTER' | 'ADMIN' | 'SHOP_OWNER',
                      })
                    }
                    className="w-full px-4 py-2 bg-[#12123a] border border-[rgba(255,255,255,0.06)] rounded-lg text-white"
                  >
                    <option value="USER">User</option>
                    <option value="BETA_TESTER">Beta tester</option>
                    <option value="ADMIN">Admin</option>
                    <option value="SHOP_OWNER">Shop Owner</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#f0f0f5] mb-1">Coins</label>
                  <input
                    type="number"
                    value={formData.coins}
                    onChange={(e) => setFormData({ ...formData, coins: parseInt(e.target.value) || 0 })}
                    className="w-full px-4 py-2 bg-[#12123a] border border-[rgba(255,255,255,0.06)] rounded-lg text-white"
                  />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="emailVerified"
                  checked={formData.emailVerified}
                  onChange={(e) => setFormData({ ...formData, emailVerified: e.target.checked })}
                  className="rounded border-[rgba(255,255,255,0.06)]"
                />
                <label htmlFor="emailVerified" className="text-sm text-[#f0f0f5]">Email verified</label>
              </div>
              <div className="flex gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(false)}
                  className="flex-1 py-3 bg-[#12123a] hover:bg-[#100d22] text-white rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 py-3 bg-gradient-to-r bg-[#ff2ea6] hover:bg-[#E879F9] text-white rounded-lg transition-colors disabled:opacity-50"
                >
                  {loading ? 'Creating...' : 'Create User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit User Modal */}
      {editUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-2xl p-6 w-full max-w-md">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl font-bold text-white">Edit User</h2>
              <button onClick={() => setEditUser(null)} className="text-[#8888aa] hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleUpdate} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-[#f0f0f5] mb-1">Email</label>
                <input
                  type="email"
                  disabled
                  value={formData.email}
                  className="w-full px-4 py-2 bg-[#12123a] border border-[rgba(255,255,255,0.06)] rounded-lg text-gray-500 cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[#f0f0f5] mb-1">Name</label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full px-4 py-2 bg-[#12123a] border border-[rgba(255,255,255,0.06)] rounded-lg text-white"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[#f0f0f5] mb-1">New Password (leave empty to keep current)</label>
                <input
                  type="password"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  className="w-full px-4 py-2 bg-[#12123a] border border-[rgba(255,255,255,0.06)] rounded-lg text-white"
                  placeholder="••••••••"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-[#f0f0f5] mb-1">Role</label>
                  <select
                    value={formData.role}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        role: e.target.value as 'USER' | 'BETA_TESTER' | 'ADMIN' | 'SHOP_OWNER',
                      })
                    }
                    className="w-full px-4 py-2 bg-[#12123a] border border-[rgba(255,255,255,0.06)] rounded-lg text-white"
                  >
                    <option value="USER">User</option>
                    <option value="BETA_TESTER">Beta tester</option>
                    <option value="ADMIN">Admin</option>
                    <option value="SHOP_OWNER">Shop Owner</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#f0f0f5] mb-1">Coins</label>
                  <input
                    type="number"
                    value={formData.coins}
                    onChange={(e) => setFormData({ ...formData, coins: parseInt(e.target.value) || 0 })}
                    className="w-full px-4 py-2 bg-[#12123a] border border-[rgba(255,255,255,0.06)] rounded-lg text-white"
                  />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="editEmailVerified"
                  checked={formData.emailVerified}
                  onChange={(e) => setFormData({ ...formData, emailVerified: e.target.checked })}
                  className="rounded border-[rgba(255,255,255,0.06)]"
                />
                <label htmlFor="editEmailVerified" className="text-sm text-[#f0f0f5]">Email verified</label>
              </div>
              <div className="flex gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setEditUser(null)}
                  className="flex-1 py-3 bg-[#12123a] hover:bg-[#100d22] text-white rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 py-3 bg-gradient-to-r bg-[#ff2ea6] hover:bg-[#E879F9] text-white rounded-lg transition-colors disabled:opacity-50"
                >
                  {loading ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-2xl p-6 w-full max-w-md text-center">
            <div className="inline-flex items-center justify-center w-16 h-16 mb-4 rounded-2xl bg-red-500/20">
              <Trash2 className="w-8 h-8 text-red-400" />
            </div>
            <h2 className="text-xl font-bold text-white mb-2">Delete User?</h2>
            <p className="text-[#8888aa] mb-6">
              Are you sure you want to delete <span className="text-white font-medium">{deleteUser.email}</span>? This action cannot be undone.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setDeleteUser(null)}
                className="flex-1 py-3 bg-[#12123a] hover:bg-[#100d22] text-white rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleDelete}
                disabled={loading}
                className="flex-1 py-3 bg-red-600 hover:bg-red-500 text-white rounded-lg transition-colors disabled:opacity-50"
              >
                {loading ? 'Deleting...' : 'Delete User'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

