/**
 * Shared Department Constants
 * 
 * This file contains the standardized department list used across the entire application.
 * All components should use this list to ensure consistency.
 */

export interface DepartmentOption {
  value: string;
  label: string;
  code: string;
}

// Standardized department list matching account creation system
// Sorted alphabetically by label
export const DEPARTMENTS: DepartmentOption[] = [
  { value: 'ADMIN', label: 'Admin', code: 'AD' },
  { value: 'AI_DEPARTMENT', label: 'AI Department', code: 'AI' },
  { value: 'DATABASE_ADMINISTRATOR', label: 'Database Administrator', code: 'DB' },
  { value: 'DIGITAL_MARKETING', label: 'Digital Marketing', code: 'DM' },
  { value: 'HR_DEPARTMENT', label: 'HR Department', code: 'HR' },
  { value: 'OPERATIONS', label: 'Operations', code: 'OP' },
  { value: 'TECHBERRY_SALES', label: 'TechBerry Sales', code: 'TS' },
  { value: 'TIRONATION_SALES', label: 'Tironation Sales', code: 'TN' },
  { value: 'TRAINING_AND_DEVELOPMENT', label: 'Training and Development', code: 'TD' },
] as const;

// Departments that don't require projects (HR, Sales, Digital Marketing, Admin)
export const DEPARTMENTS_WITHOUT_PROJECTS = ['HR', 'TS', 'TN', 'DM', 'AD'];

// Helper function to get department by code
export const getDepartmentByCode = (code: string): DepartmentOption | undefined => {
  return DEPARTMENTS.find(dept => (dept.code || '').toUpperCase() === (code || '').toUpperCase());
};

// Helper function to get department by value
export const getDepartmentByValue = (value: string): DepartmentOption | undefined => {
  return DEPARTMENTS.find(dept => (dept.value || '').toUpperCase() === (value || '').toUpperCase());
};

// Helper function to get department by label
export const getDepartmentByLabel = (label: string): DepartmentOption | undefined => {
  return DEPARTMENTS.find(dept => dept.label === label);
};

// Departments that require teams
export const DEPARTMENTS_WITH_TEAMS = ['AI_DEPARTMENT', 'DATABASE_ADMINISTRATOR'];
export const DEPARTMENT_CODES_WITH_TEAMS = ['AI', 'DB'];

// Helper function to check if a department requires teams
export const departmentRequiresTeams = (departmentValue?: string, departmentCode?: string): boolean => {
  if (!departmentValue && !departmentCode) return false;
  
  if (departmentValue) {
    return DEPARTMENTS_WITH_TEAMS.includes(departmentValue.toUpperCase());
  }
  
  if (departmentCode) {
    return DEPARTMENT_CODES_WITH_TEAMS.includes(departmentCode.toUpperCase());
  }
  
  return false;
};

