export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type PackageType = 'SINGLE_150K' | 'PACKAGE_3X_400K';

export type WABotMode = 'MIXED_SAFE' | 'DEDICATED_CLINIC';
export type WABotSessionStatus = 'BOT_ACTIVE' | 'HUMAN_HANDOVER' | 'PAUSED';
export type WABotMessageRole = 'user' | 'assistant' | 'system';

export type AppointmentStatus =
  | 'BOOKED'
  | 'CONFIRMED'
  | 'COMPLETED'
  | 'NO_SHOW'
  | 'RESCHEDULED'
  | 'CANCELLED';

export type ProtocolStatus = 'DRAFT_REVIEW' | 'PUBLISHED';

export type WATriggerType =
  | 'BOOKING'
  | 'H_MINUS_1'
  | 'H_MINUS_2H'
  | 'POST_REVIEW'
  | 'H_PLUS_3'
  | 'WEEKLY_CHECKIN';

export type WAQueueStatus = 'PENDING' | 'SENT' | 'FAILED' | 'CANCELLED';

export type ClinicDomain = 'totok_saraf' | 'hipnoterapi';
export type ClinicEncounterStatus = 'DRAFT' | 'SIGNED_LOCKED';
export type VakogDominant = 'VISUAL' | 'AUDITORI' | 'KINESTETIK' | 'CAMPURAN';
export type HypnoValuePreference = 'ISLAMI_DOA' | 'NETRAL_UNIVERSAL';

export interface Database {
  public: {
    Tables: {
      leads_triage: {
        Row: {
          id: string;
          complaint_category: string | null;
          duration: string | null;
          prior_treatments: Json | null;
          disrupted_activity: string | null;
          readiness_score: number;
          triage_summary: string | null;
          disclaimer_accepted: boolean;
          utm_source: string | null;
          utm_medium: string | null;
          utm_campaign: string | null;
          utm_content: string | null;
          fbclid: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          complaint_category?: string | null;
          duration?: string | null;
          prior_treatments?: Json | null;
          disrupted_activity?: string | null;
          readiness_score?: number;
          triage_summary?: string | null;
          disclaimer_accepted?: boolean;
          utm_source?: string | null;
          utm_medium?: string | null;
          utm_campaign?: string | null;
          utm_content?: string | null;
          fbclid?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          complaint_category?: string | null;
          duration?: string | null;
          prior_treatments?: Json | null;
          disrupted_activity?: string | null;
          readiness_score?: number;
          triage_summary?: string | null;
          disclaimer_accepted?: boolean;
          utm_source?: string | null;
          utm_medium?: string | null;
          utm_campaign?: string | null;
          utm_content?: string | null;
          fbclid?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      patients: {
        Row: {
          id: string;
          full_name: string;
          age: number | null;
          whatsapp: string;
          address: string | null;
          magic_token: string;
          pin_last4: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          full_name: string;
          age?: number | null;
          whatsapp: string;
          address?: string | null;
          magic_token: string;
          pin_last4: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          full_name?: string;
          age?: number | null;
          whatsapp?: string;
          address?: string | null;
          magic_token?: string;
          pin_last4?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      appointments: {
        Row: {
          id: string;
          patient_id: string;
          lead_id: string | null;
          slot_start: string;
          slot_end: string;
          package_type: PackageType;
          status: AppointmentStatus;
          amount_paid_idr: number;
          notes: string | null;
          utm_source: string | null;
          utm_medium: string | null;
          utm_campaign: string | null;
          utm_content: string | null;
          fbclid: string | null;
          clinic_domain?: ClinicDomain | null;
          domain_patient_id?: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          patient_id: string;
          lead_id?: string | null;
          slot_start: string;
          slot_end: string;
          package_type?: PackageType;
          status?: AppointmentStatus;
          amount_paid_idr?: number;
          notes?: string | null;
          utm_source?: string | null;
          utm_medium?: string | null;
          utm_campaign?: string | null;
          utm_content?: string | null;
          fbclid?: string | null;
          clinic_domain?: ClinicDomain | null;
          domain_patient_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          patient_id?: string;
          lead_id?: string | null;
          slot_start?: string;
          slot_end?: string;
          package_type?: PackageType;
          status?: AppointmentStatus;
          amount_paid_idr?: number;
          notes?: string | null;
          utm_source?: string | null;
          utm_medium?: string | null;
          utm_campaign?: string | null;
          utm_content?: string | null;
          fbclid?: string | null;
          clinic_domain?: ClinicDomain | null;
          domain_patient_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      patient_intakes: {
        Row: {
          id: string;
          patient_id: string;
          red_flag_checklist: Json | null;
          has_red_flag: boolean;
          medications_json: Json | null;
          lab_results_json: Json | null;
          media_urls: Json | null;
          atm_timeline_json: Json | null;
          lifestyle_json: Json | null;
          autonomic_mindbody_json: Json | null;
          somatic_pain_map: Json | null;
          voice_transcript: string | null;
          practitioner_vitals_json: Json | null;
          practitioner_notes: string | null;
          confidence_score: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          patient_id: string;
          red_flag_checklist?: Json | null;
          has_red_flag?: boolean;
          medications_json?: Json | null;
          lab_results_json?: Json | null;
          media_urls?: Json | null;
          atm_timeline_json?: Json | null;
          lifestyle_json?: Json | null;
          autonomic_mindbody_json?: Json | null;
          somatic_pain_map?: Json | null;
          voice_transcript?: string | null;
          practitioner_vitals_json?: Json | null;
          practitioner_notes?: string | null;
          confidence_score?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          patient_id?: string;
          red_flag_checklist?: Json | null;
          has_red_flag?: boolean;
          medications_json?: Json | null;
          lab_results_json?: Json | null;
          media_urls?: Json | null;
          atm_timeline_json?: Json | null;
          lifestyle_json?: Json | null;
          autonomic_mindbody_json?: Json | null;
          somatic_pain_map?: Json | null;
          voice_transcript?: string | null;
          practitioner_vitals_json?: Json | null;
          practitioner_notes?: string | null;
          confidence_score?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      clinical_protocols: {
        Row: {
          id: string;
          patient_id: string;
          intake_id: string | null;
          red_flag_status: boolean;
          red_flag_message: string | null;
          domain_scores_json: Json | null;
          agent_outputs_json: Json | null;
          safety_audit_json: Json | null;
          final_protocol_json: Json | null;
          practitioner_summary: string | null;
          patient_friendly_summary: string | null;
          loops_executed: number;
          status: ProtocolStatus;
          published_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          patient_id: string;
          intake_id?: string | null;
          red_flag_status?: boolean;
          red_flag_message?: string | null;
          domain_scores_json?: Json | null;
          agent_outputs_json?: Json | null;
          safety_audit_json?: Json | null;
          final_protocol_json?: Json | null;
          practitioner_summary?: string | null;
          patient_friendly_summary?: string | null;
          loops_executed?: number;
          status?: ProtocolStatus;
          published_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          patient_id?: string;
          intake_id?: string | null;
          red_flag_status?: boolean;
          red_flag_message?: string | null;
          domain_scores_json?: Json | null;
          agent_outputs_json?: Json | null;
          safety_audit_json?: Json | null;
          final_protocol_json?: Json | null;
          practitioner_summary?: string | null;
          patient_friendly_summary?: string | null;
          loops_executed?: number;
          status?: ProtocolStatus;
          published_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      progress_logs: {
        Row: {
          id: string;
          patient_id: string;
          pain_score: number;
          sleep_score: number;
          stress_score: number;
          adherence_pct: number;
          patient_note: string | null;
          ai_adaptation_alert: string | null;
          alert_acknowledged: boolean;
          systolic_bp: number | null;
          diastolic_bp: number | null;
          blood_sugar_mgdl: number | null;
          blood_sugar_context: string | null;
          completed_habits_json: Json | null;
          logged_at: string;
        };
        Insert: {
          id?: string;
          patient_id: string;
          pain_score: number;
          sleep_score: number;
          stress_score: number;
          adherence_pct?: number;
          patient_note?: string | null;
          ai_adaptation_alert?: string | null;
          alert_acknowledged?: boolean;
          systolic_bp?: number | null;
          diastolic_bp?: number | null;
          blood_sugar_mgdl?: number | null;
          blood_sugar_context?: string | null;
          completed_habits_json?: Json | null;
          logged_at?: string;
        };
        Update: {
          id?: string;
          patient_id?: string;
          pain_score?: number;
          sleep_score?: number;
          stress_score?: number;
          adherence_pct?: number;
          patient_note?: string | null;
          ai_adaptation_alert?: string | null;
          alert_acknowledged?: boolean;
          systolic_bp?: number | null;
          diastolic_bp?: number | null;
          blood_sugar_mgdl?: number | null;
          blood_sugar_context?: string | null;
          completed_habits_json?: Json | null;
          logged_at?: string;
        };
        Relationships: [];
      };
      wa_queue: {
        Row: {
          id: string;
          appointment_id: string | null;
          patient_id: string;
          trigger_type: WATriggerType;
          scheduled_for: string;
          message_body: string;
          status: WAQueueStatus;
          retry_count: number;
          last_error: string | null;
          sent_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          appointment_id?: string | null;
          patient_id: string;
          trigger_type: WATriggerType;
          scheduled_for: string;
          message_body: string;
          status?: WAQueueStatus;
          retry_count?: number;
          last_error?: string | null;
          sent_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          appointment_id?: string | null;
          patient_id?: string;
          trigger_type?: WATriggerType;
          scheduled_for?: string;
          message_body?: string;
          status?: WAQueueStatus;
          retry_count?: number;
          last_error?: string | null;
          sent_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      ai_usage_logs: {
        Row: {
          id: string;
          endpoint: string;
          agent_name: string;
          model_name: string;
          input_tokens: number;
          output_tokens: number;
          cost_idr: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          endpoint: string;
          agent_name: string;
          model_name: string;
          input_tokens?: number;
          output_tokens?: number;
          cost_idr?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          endpoint?: string;
          agent_name?: string;
          model_name?: string;
          input_tokens?: number;
          output_tokens?: number;
          cost_idr?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      review_feedbacks: {
        Row: {
          id: string;
          appointment_id: string;
          patient_id: string;
          rating: number;
          comment: string | null;
          routed_to_gmaps: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          appointment_id: string;
          patient_id: string;
          rating: number;
          comment?: string | null;
          routed_to_gmaps?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          appointment_id?: string;
          patient_id?: string;
          rating?: number;
          comment?: string | null;
          routed_to_gmaps?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      patient_reviews: {
        Row: {
          id: string;
          appointment_id: string;
          patient_id: string;
          rating: number;
          feedback_text: string | null;
          routed_to_gmaps: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          appointment_id: string;
          patient_id: string;
          rating: number;
          feedback_text?: string | null;
          routed_to_gmaps?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          appointment_id?: string;
          patient_id?: string;
          rating?: number;
          feedback_text?: string | null;
          routed_to_gmaps?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      wa_bot_settings: {
        Row: {
          id: number;
          is_enabled: boolean;
          mode: WABotMode;
          trigger_keywords: string[];
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: number;
          is_enabled?: boolean;
          mode?: WABotMode;
          trigger_keywords?: string[];
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: number;
          is_enabled?: boolean;
          mode?: WABotMode;
          trigger_keywords?: string[];
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      wa_bot_ignored_numbers: {
        Row: {
          id: string;
          phone: string;
          label: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          phone: string;
          label?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          phone?: string;
          label?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      wa_bot_sessions: {
        Row: {
          id: string;
          phone: string;
          sender_name: string | null;
          status: WABotSessionStatus;
          paused_until: string | null;
          source_attribution: string | null;
          draft_data: Json;
          last_interaction_at: string;
          updated_at: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          phone: string;
          sender_name?: string | null;
          status?: WABotSessionStatus;
          paused_until?: string | null;
          source_attribution?: string | null;
          draft_data?: Json;
          last_interaction_at?: string;
          updated_at?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          phone?: string;
          sender_name?: string | null;
          status?: WABotSessionStatus;
          paused_until?: string | null;
          source_attribution?: string | null;
          draft_data?: Json;
          last_interaction_at?: string;
          updated_at?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      wa_bot_messages: {
        Row: {
          id: string;
          session_phone: string;
          role: WABotMessageRole;
          content: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          session_phone: string;
          role: WABotMessageRole;
          content: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          session_phone?: string;
          role?: WABotMessageRole;
          content?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      clinic_mrn_sequences: {
        Row: {
          domain: ClinicDomain;
          year: number;
          last_number: number;
          updated_at: string;
        };
        Insert: {
          domain: ClinicDomain;
          year: number;
          last_number?: number;
          updated_at?: string;
        };
        Update: {
          domain?: ClinicDomain;
          year?: number;
          last_number?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      ts_patients: {
        Row: {
          id: string;
          mrn: string;
          legacy_patient_id: string | null;
          full_name: string;
          wa_number: string;
          age: number | null;
          gender: string | null;
          occupation_posture: string | null;
          allergies_json: Json;
          medical_history_json: Json;
          active_medications_json: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          mrn: string;
          legacy_patient_id?: string | null;
          full_name: string;
          wa_number: string;
          age?: number | null;
          gender?: string | null;
          occupation_posture?: string | null;
          allergies_json?: Json;
          medical_history_json?: Json;
          active_medications_json?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          mrn?: string;
          legacy_patient_id?: string | null;
          full_name?: string;
          wa_number?: string;
          age?: number | null;
          gender?: string | null;
          occupation_posture?: string | null;
          allergies_json?: Json;
          medical_history_json?: Json;
          active_medications_json?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      ts_encounters: {
        Row: {
          id: string;
          ts_patient_id: string;
          appointment_id: string | null;
          visit_number: number;
          encounter_date: string;
          status: ClinicEncounterStatus;
          subjective_json: Json;
          objective_json: Json;
          safety_screening_json: Json;
          lifestyle_json: Json;
          ai_reasoning_json: Json;
          ai_protocol_json: Json;
          practitioner_execution_notes: string | null;
          post_session_vas: number | null;
          signed_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          ts_patient_id: string;
          appointment_id?: string | null;
          visit_number?: number;
          encounter_date?: string;
          status?: ClinicEncounterStatus;
          subjective_json?: Json;
          objective_json?: Json;
          safety_screening_json?: Json;
          lifestyle_json?: Json;
          ai_reasoning_json?: Json;
          ai_protocol_json?: Json;
          practitioner_execution_notes?: string | null;
          post_session_vas?: number | null;
          signed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          ts_patient_id?: string;
          appointment_id?: string | null;
          visit_number?: number;
          encounter_date?: string;
          status?: ClinicEncounterStatus;
          subjective_json?: Json;
          objective_json?: Json;
          safety_screening_json?: Json;
          lifestyle_json?: Json;
          ai_reasoning_json?: Json;
          ai_protocol_json?: Json;
          practitioner_execution_notes?: string | null;
          post_session_vas?: number | null;
          signed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      hp_patients: {
        Row: {
          id: string;
          mrn: string;
          legacy_patient_id: string | null;
          full_name: string;
          wa_number: string;
          age: number | null;
          gender: string | null;
          life_role_occupation: string | null;
          vakog_dominant: VakogDominant | null;
          safe_place_description: string | null;
          value_preference: HypnoValuePreference | null;
          psychiatric_meds_notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          mrn: string;
          legacy_patient_id?: string | null;
          full_name: string;
          wa_number: string;
          age?: number | null;
          gender?: string | null;
          life_role_occupation?: string | null;
          vakog_dominant?: VakogDominant | null;
          safe_place_description?: string | null;
          value_preference?: HypnoValuePreference | null;
          psychiatric_meds_notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          mrn?: string;
          legacy_patient_id?: string | null;
          full_name?: string;
          wa_number?: string;
          age?: number | null;
          gender?: string | null;
          life_role_occupation?: string | null;
          vakog_dominant?: VakogDominant | null;
          safe_place_description?: string | null;
          value_preference?: HypnoValuePreference | null;
          psychiatric_meds_notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      hp_encounters: {
        Row: {
          id: string;
          hp_patient_id: string;
          appointment_id: string | null;
          visit_number: number;
          encounter_date: string;
          status: ClinicEncounterStatus;
          client_intake_json: Json;
          mind_profile_json: Json;
          safety_screening_json: Json;
          ai_formulation_json: Json;
          ai_script_protocol_json: Json;
          session_response_notes: string | null;
          suds_post: number | null;
          anchor_cue_established: string | null;
          signed_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          hp_patient_id: string;
          appointment_id?: string | null;
          visit_number?: number;
          encounter_date?: string;
          status?: ClinicEncounterStatus;
          client_intake_json?: Json;
          mind_profile_json?: Json;
          safety_screening_json?: Json;
          ai_formulation_json?: Json;
          ai_script_protocol_json?: Json;
          session_response_notes?: string | null;
          suds_post?: number | null;
          anchor_cue_established?: string | null;
          signed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          hp_patient_id?: string;
          appointment_id?: string | null;
          visit_number?: number;
          encounter_date?: string;
          status?: ClinicEncounterStatus;
          client_intake_json?: Json;
          mind_profile_json?: Json;
          safety_screening_json?: Json;
          ai_formulation_json?: Json;
          ai_script_protocol_json?: Json;
          session_response_notes?: string | null;
          suds_post?: number | null;
          anchor_cue_established?: string | null;
          signed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      clinic_cross_referrals: {
        Row: {
          id: string;
          from_domain: ClinicDomain;
          from_patient_id: string;
          to_domain: ClinicDomain;
          to_patient_id: string;
          referral_reason: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          from_domain: ClinicDomain;
          from_patient_id: string;
          to_domain: ClinicDomain;
          to_patient_id: string;
          referral_reason?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          from_domain?: ClinicDomain;
          from_patient_id?: string;
          to_domain?: ClinicDomain;
          to_patient_id?: string;
          referral_reason?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      generate_clinic_mrn: {
        Args: {
          p_domain: string;
          p_year?: number;
        };
        Returns: string;
      };
    };
    Enums: {
      package_type: PackageType;
      appointment_status: AppointmentStatus;
      protocol_status: ProtocolStatus;
      wa_trigger_type: WATriggerType;
      wa_queue_status: WAQueueStatus;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
}
