import { useCallback, useEffect, useState } from "react";
import api from "../services/api";
import { PageHeader } from "../components/layout/PageHeader";
import { DataTable } from "../components/ui/DataTable";
import { StatusBadge } from "../components/ui/StatusBadge";
import { EmptyState } from "../components/ui/EmptyState";
import { ErrorState } from "../components/ui/ErrorState";
import { ConfirmationDialog } from "../components/ui/ConfirmationDialog";
import { CloseIcon, PlusIcon, UsersIcon } from "../components/ui/Icons";
import { formatDateTime } from "../utils/formatters";

export const Users = () => {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    password: "",
    role: "ANALYST",
    department: "FRAUD_INVESTIGATION",
  });
  const [createError, setCreateError] = useState(null);
  const [createLoading, setCreateLoading] = useState(false);

  const [confirmUser, setConfirmUser] = useState(null);
  const [toggling, setToggling] = useState(false);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get("/users");
      if (res.data.success) {
        setUsers(res.data.data || []);
      }
    } catch (err) {
      setUsers([]);
      setError(
        err.response?.data?.message || "Failed to load platform employees."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) fetchUsers();
    });
    return () => {
      active = false;
    };
  }, [fetchUsers]);

  useEffect(() => {
    if (!showCreateModal) return;
    const handleEsc = (e) => {
      if (e.key === "Escape" && !createLoading) setShowCreateModal(false);
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [showCreateModal, createLoading]);

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    setCreateLoading(true);
    setCreateError(null);

    try {
      const res = await api.post("/users", formData);
      if (res.data.success) {
        setShowCreateModal(false);
        setFormData({
          name: "",
          email: "",
          password: "",
          role: "ANALYST",
          department: "FRAUD_INVESTIGATION",
        });
        fetchUsers();
      }
    } catch (err) {
      setCreateError(err.response?.data?.message || "Failed to create employee.");
    } finally {
      setCreateLoading(false);
    }
  };

  const handleConfirmToggleStatus = async () => {
    if (!confirmUser) return;
    setToggling(true);
    setActionError(null);
    try {
      await api.patch(`/users/${confirmUser.id}/status`, {
        isActive: !confirmUser.isActive,
      });
      setConfirmUser(null);
      fetchUsers();
    } catch (err) {
      setActionError(
        err.response?.data?.message || "Failed to update employee status."
      );
      setConfirmUser(null);
    } finally {
      setToggling(false);
    }
  };

  const columns = [
    {
      key: "userId",
      header: "Employee ID",
      render: (u) => (
        <span className="font-mono text-xs font-semibold text-[#620902]">
          {u.userId}
        </span>
      ),
    },
    {
      key: "name",
      header: "Name & Email",
      render: (u) => (
        <div>
          <span className="font-medium text-[#1F1B19] block text-xs">
            {u.name}
          </span>
          <span className="text-[11px] text-[#78716C]">{u.email}</span>
        </div>
      ),
    },
    {
      key: "role",
      header: "Role",
      render: (u) => (
        <span className="inline-flex px-2.5 py-0.5 rounded-md bg-[#FAF8F6] border border-[#E7E2DE] text-[11px] font-semibold text-[#1F1B19]">
          {u.role}
        </span>
      ),
    },
    {
      key: "department",
      header: "Department",
      render: (u) => (
        <span className="text-xs text-[#57534E]">
          {u.department?.replace(/_/g, " ")}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (u) => (
        <StatusBadge value={u.isActive ? "ACTIVE" : "DEACTIVATED"} />
      ),
    },
    {
      key: "lastLogin",
      header: "Last Login",
      render: (u) => (
        <span className="text-xs text-[#78716C] tabular-nums whitespace-nowrap">
          {u.lastLogin ? formatDateTime(u.lastLogin) : "Never"}
        </span>
      ),
    },
    {
      key: "action",
      header: "Action",
      align: "right",
      render: (u) => (
        <button
          type="button"
          onClick={() => setConfirmUser(u)}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
            u.isActive
              ? "bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] border-[#FECACA]"
              : "bg-[#F0FDF4] hover:bg-[#DCFCE7] text-[#15803D] border-[#BBF7D0]"
          }`}
        >
          {u.isActive ? "Deactivate" : "Activate"}
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Employee & User Management"
        description="Administrator controls for provisioning fraud analysts, assigning departments, and managing platform access."
        actions={
          <button
            type="button"
            onClick={() => {
              setCreateError(null);
              setShowCreateModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#620902] hover:bg-[#4D0701] text-white text-xs font-semibold rounded-lg transition-colors shadow-2xs"
          >
            <PlusIcon className="w-3.5 h-3.5" />
            <span>Create Employee</span>
          </button>
        }
      />

      {actionError && (
        <ErrorState title="Status update failed" message={actionError} />
      )}

      {error ? (
        <ErrorState
          title="Could not load employees"
          message={error}
          onRetry={fetchUsers}
        />
      ) : (
        <DataTable
          columns={columns}
          rows={users}
          loading={loading}
          emptyState={
            <EmptyState
              icon={UsersIcon}
              title="No employees registered"
              description="Provision an analyst, manager, or admin account to get started."
            />
          }
        />
      )}

      {/* Create Employee Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1B19]/45 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-user-title"
        >
          <div className="bg-white border border-[#E7E2DE] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex justify-between items-center pb-3 border-b border-[#E7E2DE]">
              <h2
                id="create-user-title"
                className="text-base font-semibold text-[#1F1B19]"
              >
                Provision New Employee
              </h2>
              <button
                type="button"
                disabled={createLoading}
                onClick={() => setShowCreateModal(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1F1B19] hover:bg-[#FAF8F6]"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>

            {createError && (
              <div
                role="alert"
                className="bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-xs p-3 rounded-lg"
              >
                {createError}
              </div>
            )}

            <form onSubmit={handleCreateSubmit} className="space-y-3.5 text-xs">
              <div>
                <label
                  htmlFor="emp-name"
                  className="block font-medium text-[#1F1B19] mb-1"
                >
                  Full Name
                </label>
                <input
                  id="emp-name"
                  type="text"
                  required
                  minLength={3}
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="e.g. Vikram Desai"
                  className="w-full px-3 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-[#1F1B19] focus:bg-white focus:border-[#620902] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="emp-email"
                  className="block font-medium text-[#1F1B19] mb-1"
                >
                  Work Email
                </label>
                <input
                  id="emp-email"
                  type="email"
                  required
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  placeholder="vikram@finguard.ai"
                  className="w-full px-3 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-[#1F1B19] focus:bg-white focus:border-[#620902] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="emp-password"
                  className="block font-medium text-[#1F1B19] mb-1"
                >
                  Initial Password
                </label>
                <input
                  id="emp-password"
                  type="password"
                  required
                  minLength={8}
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  placeholder="Minimum 8 characters"
                  className="w-full px-3 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-[#1F1B19] focus:bg-white focus:border-[#620902] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="emp-role"
                    className="block font-medium text-[#1F1B19] mb-1"
                  >
                    Role
                  </label>
                  <select
                    id="emp-role"
                    value={formData.role}
                    onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                    className="w-full px-3 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-[#1F1B19] focus:bg-white focus:border-[#620902] focus:outline-none"
                  >
                    <option value="ANALYST">Analyst</option>
                    <option value="MANAGER">Manager</option>
                    <option value="ADMIN">Admin</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="emp-dept"
                    className="block font-medium text-[#1F1B19] mb-1"
                  >
                    Department
                  </label>
                  <select
                    id="emp-dept"
                    value={formData.department}
                    onChange={(e) =>
                      setFormData({ ...formData, department: e.target.value })
                    }
                    className="w-full px-3 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-[#1F1B19] focus:bg-white focus:border-[#620902] focus:outline-none"
                  >
                    <option value="FRAUD_INVESTIGATION">Fraud Investigation</option>
                    <option value="RISK_MANAGEMENT">Risk Management</option>
                    <option value="COMPLIANCE">Compliance</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E7E2DE]">
                <button
                  type="button"
                  disabled={createLoading}
                  onClick={() => setShowCreateModal(false)}
                  className="px-3.5 py-2 bg-white border border-[#E7E2DE] hover:bg-[#FAF8F6] text-[#1F1B19] rounded-lg font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createLoading}
                  className="px-4 py-2 bg-[#620902] hover:bg-[#4D0701] text-white font-semibold rounded-lg disabled:opacity-50"
                >
                  {createLoading ? "Creating..." : "Create Employee"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmation Dialog for Deactivating / Activating User */}
      <ConfirmationDialog
        open={Boolean(confirmUser)}
        title={
          confirmUser?.isActive
            ? `Deactivate ${confirmUser?.name}?`
            : `Activate ${confirmUser?.name}?`
        }
        description={
          confirmUser?.isActive
            ? `This will immediately revoke platform access for ${confirmUser?.email} (${confirmUser?.userId}). Existing audit logs and case notes will be preserved.`
            : `This will restore platform access for ${confirmUser?.email} (${confirmUser?.userId}).`
        }
        confirmLabel={confirmUser?.isActive ? "Deactivate User" : "Activate User"}
        tone={confirmUser?.isActive ? "danger" : "primary"}
        loading={toggling}
        onConfirm={handleConfirmToggleStatus}
        onCancel={() => setConfirmUser(null)}
      />
    </div>
  );
};
