/** One request as the node wrote it down. These are all the fields there are. */
export interface LogRow {
  ref: string;
  t_ms: number;
  src_ip: string;
  is_exit: boolean | null;
  country: string | null;
  as_number: number | null;
  ja4: string | null;
  headers: Record<string, string>;
  body_bytes: number;
  chain: number;
  /** Method names of the calls in the request, or `head` for the free timetable. */
  method: string;
  calls: { id: unknown; method: string; params: unknown[] }[];
  auth: 'ticket' | 'key' | 'none';
  api_key: string | null;
  ticket_epoch: number | null;
  ticket_serial: string | null;
  ticket_sig: string | null;
  status: number;
  upstream_ms: number | null;
}
