import api from '../api/axios';
import type { User, UserStats, StudentEditRequest, CreateStudentEditRequestPayload } from '../types';
import { setCachedTutorStudents, clearCachedTutorClassSections } from '../utils/tutorCohortHelpers';

export interface GetUsersParams {
  search?: string;
  role?: string;
  status?: string;
  ordering?: string;
  page?: number;
  page_size?: number;
  assigned_tutor?: string;
  subject?: string;
  aral_level?: string;
  grade_level?: string;
  section?: string;
  include_graduated?: boolean;
  include_dropped?: boolean;
  archived?: boolean;
}

export interface GetUsersResponse {
  count: number;
  next: string | null;
  previous: string | null;
  results: User[];
}

export interface DuplicateStudentNameMatch {
  id?: string;
  first_name: string;
  middle_name: string;
  last_name: string;
  existing_lrn: string;
  existing_full_name: string;
  existing_middle_name: string;
}

export interface StudentDuplicateCheckInput {
  id?: string;
  first_name: string;
  middle_name?: string;
  last_name: string;
}

export interface UserActivityItem {
  id: string;
  timestamp: string;
  formatted_time: string;
  action: string;
  event_type: 'LOGIN' | 'LOGOUT' | 'OTHER';
  ip_address: string;
  user_agent: string;
  details: Record<string, any> | null;
}

export interface UserActivityResponse {
  user_id: string;
  full_name: string;
  email: string;
  count: number;
  activities: UserActivityItem[];
}

let cachedTutors: { data: User[]; timestamp: number } | null = null;
const TUTOR_CACHE_TTL_MS = 60000;

const tutorStudentsCache = new Map<string, { data: User[]; timestamp: number }>();
const TUTOR_STUDENTS_CACHE_TTL_MS = 60000;

export const invalidateTutorStudentsCache = (tutorId?: string | number): void => {
  if (tutorId) {
    tutorStudentsCache.delete(String(tutorId));
  } else {
    tutorStudentsCache.clear();
  }
};

const inFlightUserRequests = new Map<string, Promise<User[]>>();

export const userService = {
  getUsers: async (params: GetUsersParams = {}): Promise<GetUsersResponse> => {
    const response = await api.get<GetUsersResponse>('/users/', { params });
    return response.data;
  },

  getAllUsers: async (params: GetUsersParams = {}): Promise<User[]> => {
    const queryKey = JSON.stringify(params);
    const existingPromise = inFlightUserRequests.get(queryKey);
    if (existingPromise) {
      return existingPromise;
    }

    const isPureTutorStudentsQuery =
      params.role === 'student' &&
      !!params.assigned_tutor &&
      !params.search &&
      !params.status &&
      !params.grade_level &&
      !params.section &&
      !params.subject &&
      !params.ordering;

    const tutorKey = isPureTutorStudentsQuery ? String(params.assigned_tutor) : null;

    if (tutorKey) {
      const cached = tutorStudentsCache.get(tutorKey);
      if (cached && Date.now() - cached.timestamp < TUTOR_STUDENTS_CACHE_TTL_MS) {
        return cached.data;
      }
    }

    const fetchPromise = (async () => {
      const users: User[] = [];
      let page = 1;
      // Request page_size: 200 to fetch in a single HTTP request for typical class rosters
      let response = await userService.getUsers({ ...params, page, page_size: 200 } as any);
      users.push(...response.results);
      while (response.next) {
        page += 1;
        response = await userService.getUsers({ ...params, page, page_size: 200 } as any);
        users.push(...response.results);
      }

      if (tutorKey) {
        tutorStudentsCache.set(tutorKey, { data: users, timestamp: Date.now() });
        setCachedTutorStudents(tutorKey, users);
      }

      return users;
    })().finally(() => {
      inFlightUserRequests.delete(queryKey);
    });

    inFlightUserRequests.set(queryKey, fetchPromise);
    return fetchPromise;
  },

  checkExistingLrns: async (lrns: string[]): Promise<string[]> => {
    if (!lrns || lrns.length === 0) return [];
    try {
      const response = await api.post<{ existing_lrns: string[] }>('/users/check-lrns/', { lrns });
      return response.data.existing_lrns || [];
    } catch (err) {
      console.warn('Failed to call check-lrns endpoint, falling back to student list check:', err);
      try {
        const existingStudents = await userService.getAllUsers({ role: 'student' });
        const set = new Set(existingStudents.map((s) => s.lrn).filter(Boolean));
        return lrns.filter((l) => set.has(l));
      } catch {
        return [];
      }
    }
  },

  checkExistingStudents: async (
    lrns: string[],
    students: StudentDuplicateCheckInput[]
  ): Promise<{ existing_lrns: string[]; duplicate_names: DuplicateStudentNameMatch[] }> => {
    if ((!lrns || lrns.length === 0) && (!students || students.length === 0)) {
      return { existing_lrns: [], duplicate_names: [] };
    }
    try {
      const response = await api.post<{
        existing_lrns?: string[];
        duplicate_names?: DuplicateStudentNameMatch[];
      }>('/users/check-lrns/', { lrns, students });
      return {
        existing_lrns: response.data.existing_lrns || [],
        duplicate_names: response.data.duplicate_names || [],
      };
    } catch (err) {
      console.warn('Failed to call check-lrns endpoint for students:', err);
      return { existing_lrns: [], duplicate_names: [] };
    }
  },

  getUser: async (id: string): Promise<User> => {
    const response = await api.get<User>(`/users/${id}/`);
    return response.data;
  },

  createUser: async (data: any): Promise<User> => {
    const response = await api.post<User>('/users/', data);
    if (data?.role === 'tutor') {
      cachedTutors = null;
    }
    if (data?.role === 'student' || data?.assigned_tutor) {
      invalidateTutorStudentsCache(data?.assigned_tutor);
    }
    return response.data;
  },

  updateUser: async (id: string, data: any): Promise<User> => {
    const response = await api.patch<User>(`/users/${id}/`, data);
    cachedTutors = null;
    clearCachedTutorClassSections(id);
    invalidateTutorStudentsCache(id);
    if (data?.assigned_tutor) {
      invalidateTutorStudentsCache(data.assigned_tutor);
      clearCachedTutorClassSections(data.assigned_tutor);
    }
    try {
      const stored = sessionStorage.getItem('user');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && String(parsed.id) === String(id)) {
          sessionStorage.setItem('user', JSON.stringify(response.data));
        }
      }
    } catch {
      // Ignore storage errors
    }
    return response.data;
  },

  updateCustomRiskRemark: async (
    studentId: string,
    customRiskRemark: string,
    tutorId?: string
  ): Promise<{ id: string; custom_risk_remark: string; detail: string }> => {
    const response = await api.patch<{ id: string; custom_risk_remark: string; detail: string }>(
      `/users/${studentId}/risk-remark/`,
      { custom_risk_remark: customRiskRemark }
    );
    invalidateTutorStudentsCache(tutorId);
    return response.data;
  },

  activateUser: async (id: string): Promise<{ detail: string }> => {
    const response = await api.patch<{ detail: string }>(`/users/${id}/activate/`);
    return response.data;
  },

  deactivateUser: async (id: string): Promise<{ detail: string }> => {
    const response = await api.patch<{ detail: string }>(`/users/${id}/deactivate/`);
    return response.data;
  },

  archiveUser: async (id: string, reason: string): Promise<{ detail: string; archive_reason: string }> => {
    const response = await api.patch<{ detail: string; archive_reason: string }>(`/users/${id}/archive/`, { reason });
    cachedTutors = null;
    invalidateTutorStudentsCache();
    return response.data;
  },

  restoreUser: async (id: string): Promise<{ detail: string }> => {
    const response = await api.patch<{ detail: string }>(`/users/${id}/restore/`);
    cachedTutors = null;
    invalidateTutorStudentsCache();
    return response.data;
  },

  bulkAssignTutor: async (
    studentIds: string[],
    tutorId: string | null
  ): Promise<{ detail: string; updated_count: number; tutor_name: string }> => {
    const response = await api.post<{ detail: string; updated_count: number; tutor_name: string }>(
      '/users/bulk-assign-tutor/',
      {
        student_ids: studentIds,
        tutor_id: tutorId,
      }
    );
    invalidateTutorStudentsCache(tutorId || undefined);
    return response.data;
  },

  getUserActivity: async (id: string): Promise<UserActivityResponse> => {
    const response = await api.get<UserActivityResponse>(`/users/${id}/activity/`);
    return response.data;
  },

  getStats: async (): Promise<UserStats> => {
    const response = await api.get<UserStats>('/users/stats/');
    return response.data;
  },

  getCachedTutors: (): User[] | null => {
    if (cachedTutors && (Date.now() - cachedTutors.timestamp) < TUTOR_CACHE_TTL_MS) {
      return cachedTutors.data;
    }
    return null;
  },

  clearTutorsCache: (): void => {
    cachedTutors = null;
  },

  getTutors: async (forceRefresh = false): Promise<User[]> => {
    if (!forceRefresh && cachedTutors && (Date.now() - cachedTutors.timestamp) < TUTOR_CACHE_TTL_MS) {
      return cachedTutors.data;
    }
    const response = await api.get<User[]>('/users/tutors/');
    cachedTutors = { data: response.data, timestamp: Date.now() };
    return response.data;
  },

  getStaff: async (): Promise<User[]> => {
    const response = await api.get<GetUsersResponse>('/users/', { params: { role: 'staff' } });
    return response.data.results;
  },

  getStudentEditRequests: async (params?: { status?: string; student_id?: string }): Promise<{ count: number; pending_count: number; results: StudentEditRequest[] }> => {
    const response = await api.get<{ count: number; pending_count: number; results: StudentEditRequest[] }>('/users/student-edit-requests/', { params });
    return response.data;
  },

  createStudentEditRequest: async (payload: CreateStudentEditRequestPayload): Promise<StudentEditRequest> => {
    const response = await api.post<StudentEditRequest>('/users/student-edit-requests/', payload);
    return response.data;
  },

  reviewStudentEditRequest: async (
    id: string,
    action: 'approve' | 'reject',
    rejection_reason?: string
  ): Promise<{ detail: string; request: StudentEditRequest }> => {
    const response = await api.patch<{ detail: string; request: StudentEditRequest }>(
      `/users/student-edit-requests/${id}/review/`,
      { action, rejection_reason }
    );
    return response.data;
  },

  cancelStudentEditRequest: async (id: string): Promise<{ detail: string }> => {
    const response = await api.delete<{ detail: string }>(`/users/student-edit-requests/${id}/`);
    return response.data;
  },

  getExistingSections: async (grade?: string): Promise<string[]> => {
    try {
      const params = grade ? { grade } : {};
      const response = await api.get<{ sections: string[] }>('/users/sections/', { params });
      return response.data.sections || [];
    } catch (err) {
      console.warn('Failed to fetch existing sections from API:', err);
      return [];
    }
  },
};


