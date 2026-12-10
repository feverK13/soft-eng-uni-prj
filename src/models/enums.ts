export type Role = 'employee' | 'manager' | 'admin'
export type LeaveType = 'vacation' | 'sick' | 'timeoff'
export type LeaveStatus = 'pending' | 'approved' | 'rejected'

export const ROLE_LABEL: Record<Role, string> = {
  employee: 'Працівник',
  manager: 'Керівник відділу',
  admin: 'Адміністратор',
}

export const LEAVE_TYPE_LABEL: Record<LeaveType, string> = {
  vacation: 'Відпустка',
  sick: 'Лікарняний',
  timeoff: 'Відгул',
}

export const LEAVE_STATUS_LABEL: Record<LeaveStatus, string> = {
  pending: 'Очікує',
  approved: 'Затверджено',
  rejected: 'Відхилено',
}

export const LEAVE_TYPES = Object.keys(LEAVE_TYPE_LABEL) as LeaveType[]
export const ROLES = Object.keys(ROLE_LABEL) as Role[]
