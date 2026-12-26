import Worldbuilder, { onlineApi } from "./Worldbuilder.jsx";
import { useRegisterSW } from "virtual:pwa-register/react";
import WorldDevice from "./WorldDevice.jsx";
import {
  bindDeviceAccount,
  offlineIdentity,
  lockDevice,
  syncDevice,
} from "./worldOffline.js";
import { useEffect, useRef, useState } from "react";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "";
const SIGN_OUT_PATH = "/oauth2/sign_out";
const THEME_STORAGE_KEY = "homelab-theme";
const AUTH_STATUS_PATH = "/api/auth/status";
const AUTH_PROVIDERS_PATH = "/api/auth/providers";
const DOCUMENTS_TREE_PATH = "/api/documents/tree";
const DOCUMENT_OBJECT_PATH = "/api/documents/object";
const DOCUMENT_UPLOAD_PATH = "/api/documents/upload";
const DOCUMENT_EVENTS_PATH = "/api/documents/events";
const DOCUMENT_INVENTORY_PATH = "/api/documents/inventory";
const DOCUMENT_SEARCH_PATH = "/api/documents/search";
const DOCUMENT_CONTEXT_PATH = "/api/documents/context";
const DOCUMENT_HISTORY_PATH = "/api/documents/history";
const DOCUMENT_CURATION_PATH = "/api/documents/curation";
const DOCUMENT_EDIT_TEXT_PATH = "/api/documents/edit-text";
const DOCUMENT_REPROCESS_PATH = "/api/documents/reprocess";
const DOCUMENT_REVERT_PATH = "/api/documents/revert";
const DOCUMENT_SCAN_BUCKET_PATH = "/api/documents/scan-bucket";
const ASSISTANT_CONVERSATIONS_PATH = "/api/assistant/conversations";
const ASSISTANT_CHAT_PATH = "/api/assistant/chat";
const ASSISTANT_MEMORIES_PATH = "/api/assistant/memories";
const ASSISTANT_PROPOSALS_PATH = "/api/assistant/proposals";
const ASSISTANT_AUDITS_PATH = "/api/assistant/audits";
const TOAST_DISMISS_MS = 6000;

const actions = [
	{
		id: "external",
		label: "User Count via External API",
		method: "GET",
		path: "/api/users/count",
		description: "Fetches the total number of users from Postgres through the public Go service.",
	},
];

function pageFromHash() {
	if (typeof window === "undefined") {
		return "overview";
	}
	if (window.location.hash.startsWith("#/worlds/")) return "worlds";
	switch (window.location.hash) {
		case "#/worlds":
			return "worlds";
		case "#/assistant":
			return "assistant";
		case "#/documents":
			return "documents";
		case "#/inventory":
			return "inventory";
		case "#/search":
			return "search";
		default:
			return "overview";
	}
}

function apiUrl(path) {
	return `${API_BASE_URL}${path}`;
}

async function callApi({ method, path, body }) {
  const response = await fetch(apiUrl(path), {
    redirect: "manual",
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });

  if (response.type === "opaqueredirect")
    throw Object.assign(new Error("Sign in again"), { status: 401 });
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const message =
      payload?.error ??
      payload?.message ??
      `${response.status} ${response.statusText}`.trim();
    throw Object.assign(new Error(message || "Request failed"), {
      status: response.status,
    });
  }

  return payload;
}

async function fetchAuthStatus() {
	return callApi({ method: "GET", path: AUTH_STATUS_PATH });
}

async function fetchAuthProviders() {
	return callApi({ method: "GET", path: AUTH_PROVIDERS_PATH });
}

async function fetchDocumentsTree(prefix) {
	const params = new URLSearchParams();
	if (prefix) {
		params.set("prefix", prefix);
	}

	return callApi({
		method: "GET",
		path: `${DOCUMENTS_TREE_PATH}${params.size > 0 ? `?${params.toString()}` : ""}`,
	});
}

async function fetchDocumentObject(objectKey) {
	const params = new URLSearchParams({ objectKey });
	const response = await fetch(apiUrl(`${DOCUMENT_OBJECT_PATH}?${params.toString()}`));

	if (!response.ok) {
		let message = `${response.status} ${response.statusText}`.trim();
		try {
			const payload = await response.json();
			message = payload?.error ?? message;
		} catch {
			// Ignore JSON parsing errors for binary responses.
		}
		throw new Error(message || "Request failed");
	}

	return response;
}

async function uploadDocument(file, prefix, objectName) {
	const formData = new FormData();
	formData.append("file", file);

	if (objectName) {
		formData.append("objectKey", joinObjectKey(prefix, objectName));
	} else if (prefix) {
		formData.append("prefix", prefix);
	}

	const response = await fetch(apiUrl(DOCUMENT_UPLOAD_PATH), {
		method: "POST",
		body: formData,
	});

	let payload = null;
	try {
		payload = await response.json();
	} catch {
		payload = null;
	}

	if (!response.ok) {
		throw new Error(payload?.error ?? `${response.status} ${response.statusText}`.trim());
	}

	return payload;
}

async function searchDocuments(request) {
	return callApi({
		method: "POST",
		path: DOCUMENT_SEARCH_PATH,
		body: request,
	});
}

async function fetchDocumentInventory(request) {
	return callApi({
		method: "POST",
		path: DOCUMENT_INVENTORY_PATH,
		body: request,
	});
}

async function fetchDocumentContext(request) {
	return callApi({
		method: "POST",
		path: DOCUMENT_CONTEXT_PATH,
		body: request,
	});
}

async function fetchDocumentHistory(request) {
	return callApi({
		method: "POST",
		path: DOCUMENT_HISTORY_PATH,
		body: request,
	});
}

async function updateDocumentCuration(request) {
	return callApi({
		method: "POST",
		path: DOCUMENT_CURATION_PATH,
		body: request,
	});
}

async function editTextDocument(request) {
	return callApi({
		method: "POST",
		path: DOCUMENT_EDIT_TEXT_PATH,
		body: request,
	});
}

async function reprocessDocument(request) {
	return callApi({
		method: "POST",
		path: DOCUMENT_REPROCESS_PATH,
		body: request,
	});
}

async function revertDocument(request) {
	return callApi({
		method: "POST",
		path: DOCUMENT_REVERT_PATH,
		body: request,
	});
}

async function scanDocumentsBucket(request) {
	return callApi({
		method: "POST",
		path: DOCUMENT_SCAN_BUCKET_PATH,
		body: request,
	});
}

async function fetchAssistantConversations() {
	return callApi({
		method: "GET",
		path: ASSISTANT_CONVERSATIONS_PATH,
	});
}

async function fetchAssistantConversation(conversationId) {
	return callApi({
		method: "GET",
		path: `${ASSISTANT_CONVERSATIONS_PATH}/${encodeURIComponent(conversationId)}`,
	});
}

async function sendAssistantChat(request) {
	return callApi({
		method: "POST",
		path: ASSISTANT_CHAT_PATH,
		body: request,
	});
}

async function fetchAssistantMemories() {
	return callApi({
		method: "GET",
		path: ASSISTANT_MEMORIES_PATH,
	});
}

async function createAssistantMemory(request) {
	return callApi({
		method: "POST",
		path: ASSISTANT_MEMORIES_PATH,
		body: request,
	});
}

async function archiveAssistantMemory(memoryId) {
	return callApi({
		method: "POST",
		path: `${ASSISTANT_MEMORIES_PATH}/${encodeURIComponent(memoryId)}/archive`,
		body: {},
	});
}

async function createAssistantProposal(request) {
	return callApi({
		method: "POST",
		path: ASSISTANT_PROPOSALS_PATH,
		body: request,
	});
}

async function fetchAssistantProposals(conversationId) {
	const params = new URLSearchParams({ conversationId });
	return callApi({
		method: "GET",
		path: `${ASSISTANT_PROPOSALS_PATH}?${params.toString()}`,
	});
}

async function decideAssistantProposal(proposalId, action, body = {}) {
	return callApi({
		method: "POST",
		path: `${ASSISTANT_PROPOSALS_PATH}/${encodeURIComponent(proposalId)}/${action}`,
		body,
	});
}

async function fetchAssistantAudits(conversationId = "") {
	const params = new URLSearchParams();
	if (conversationId) {
		params.set("conversationId", conversationId);
	}
	return callApi({
		method: "GET",
		path: `${ASSISTANT_AUDITS_PATH}${params.size > 0 ? `?${params.toString()}` : ""}`,
	});
}

function authSummary(status) {
	if (!status) {
		return "Authentication status has not been loaded yet.";
	}

	if (status.valid) {
		return `Signed in as ${status.email}.`;
	}

	if (status.mode === "none") {
		return "No authenticated identity is present.";
	}

	return status.invalidReason || "The authenticated identity is not recognized.";
}

function providerSummary(provider) {
	if (!provider) {
		return "Federated login options have not been loaded yet.";
	}

	if (provider.configured) {
		return `Federated sign-in is available through ${provider.name}.`;
	}

	return `${provider.name} sign-in is not configured in the public API yet.`;
}

function authTone(status, loading) {
	if (loading) {
		return "checking";
	}
	return status?.valid ? "success" : "warning";
}

function authLabel(status, loading) {
	if (loading) {
		return "Checking authentication";
	}
	return status?.valid ? "Authenticated" : "Signed out";
}

function authInitial(status) {
	if (status?.email) {
		return status.email[0].toUpperCase();
	}
	return "L";
}

function isTextContentType(contentType) {
	if (!contentType) {
		return false;
	}
	const normalized = contentType.split(";")[0].trim().toLowerCase();
	return normalized.startsWith("text/") || normalized === "application/json";
}

function fileDescription(entry) {
	if (!entry) {
		return "Select a file to preview it here.";
	}

	if (entry.type === "folder") {
		return "Open folders to keep browsing deeper into the documents bucket.";
	}

	return entry.contentType
		? `${entry.contentType} • ${formatBytes(entry.sizeBytes)}`
		: formatBytes(entry.sizeBytes);
}

function formatBytes(value) {
	if (!value) {
		return "0 B";
	}
	const units = ["B", "KB", "MB", "GB"];
	let size = value;
	let unitIndex = 0;
	while (size >= 1024 && unitIndex < units.length - 1) {
		size /= 1024;
		unitIndex += 1;
	}
	return `${size.toFixed(size >= 10 || unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

function formatTimestamp(value) {
	if (!value) {
		return "Unknown time";
	}

	const parsed = new Date(value);
	if (Number.isNaN(parsed.getTime())) {
		return value;
	}

	return parsed.toLocaleString();
}

function joinObjectKey(prefix, name) {
	const cleanName = name.replaceAll("\\", "/").replace(/^\/+/, "");
	return `${prefix ?? ""}${cleanName}`;
}

function documentDownloadUrl(objectKey) {
	const params = new URLSearchParams({ objectKey, download: "1" });
	return apiUrl(`${DOCUMENT_OBJECT_PATH}?${params.toString()}`);
}

function documentOpenUrl(objectKey) {
	const params = new URLSearchParams({ objectKey });
	return apiUrl(`${DOCUMENT_OBJECT_PATH}?${params.toString()}`);
}

function citationLabel(result) {
	return (
		result?.citation?.label ??
		`${result?.objectKey || result?.documentId || "document"} chunk ${result?.chunkIndex ?? 0}`
	);
}

function formatSimilarity(value) {
	if (typeof value !== "number" || Number.isNaN(value)) {
		return "0%";
	}
	return `${Math.round(value * 100)}%`;
}

function searchSubtitle(resultCount, loading) {
	if (loading) {
		return "Searching processed chunks";
	}
	if (resultCount === 1) {
		return "1 matching chunk";
	}
	return `${resultCount} matching chunks`;
}

function inventorySubtitle(resultCount, loading, loaded) {
	if (loading) {
		return "Loading inventory rows";
	}
	if (!loaded) {
		return "Inventory not loaded";
	}
	if (resultCount === 1) {
		return "1 inventory row";
	}
	return `${resultCount} inventory rows`;
}

function statusLabel(status) {
	return status || "unknown";
}

function statusClass(status) {
	switch (status) {
		case "processed":
			return "success";
		case "failed":
		case "unsupported":
			return "error";
		case "pending":
		case "processing":
			return "busy";
		default:
			return "";
	}
}

function lifecycleTone(subject) {
	switch (subject) {
		case "documents.events.processor.completed":
			return "success";
		case "documents.events.processor.failed":
			return "error";
		default:
			return "info";
	}
}

function lifecycleTitle(subject) {
	switch (subject) {
		case "documents.events.minio.stored":
			return "Document stored";
		case "documents.events.processor.queued":
			return "Processing queued";
		case "documents.events.processor.started":
			return "Processing started";
		case "documents.events.processor.completed":
			return "Processing completed";
		case "documents.events.processor.failed":
			return "Processing failed";
		default:
			return "Document updated";
	}
}

function lifecycleDescription(event) {
	const target = event.objectKey || event.documentId || "document";
	switch (event.subject) {
		case "documents.events.processor.failed":
			return `${target}: ${event.error || "processing failed"}`;
		case "documents.events.processor.completed":
			return `${target} is ready for retrieval.`;
		case "documents.events.processor.started":
			return `${target} is being processed now.`;
		case "documents.events.processor.queued":
			return `${target} is waiting for the processor.`;
		case "documents.events.minio.stored":
			return `${target} was written to storage.`;
		default:
			return target;
	}
}

function lifecycleHistorySummary(event) {
	const payload = event?.payload ?? {};
	const target = payload.objectKey || payload.sourceUri || payload.documentId || event?.documentId;
	const details = [];

	if (target) {
		details.push(target);
	}
	if (payload.status) {
		details.push(`status ${payload.status}`);
	}
	if (typeof payload.chunkCount === "number") {
		details.push(`${payload.chunkCount} chunks`);
	}
	if (payload.error) {
		details.push(payload.error);
	}

	return details.join(" • ");
}

function stringifyHistoryPayload(payload) {
	try {
		return JSON.stringify(payload ?? {}, null, 2);
	} catch {
		return "{}";
	}
}

function contextCitationLabel(entry) {
	return entry?.citation?.label ?? entry?.reference ?? "citation";
}

function contextCitationMeta(entry) {
	const citation = entry?.citation ?? {};
	const details = [];

	if (citation.sourceUri || citation.objectKey) {
		details.push(citation.sourceUri || citation.objectKey);
	}
	if (typeof citation.processingVersion === "number") {
		details.push(`v${citation.processingVersion}`);
	}
	if (typeof citation.chunkIndex === "number") {
		details.push(`chunk ${citation.chunkIndex}`);
	}

	return details.join(" • ");
}

function proposalDecisionDetails(proposal) {
	const response = proposal?.orchestratorResponse ?? {};
	const details = [];

	if (response.reason) {
		details.push(`reason: ${response.reason}`);
	}
	if (response.status) {
		details.push(`orchestrator ${response.status}`);
	}
	if (typeof response.processingVersion === "number") {
		details.push(`processing v${response.processingVersion}`);
	}
	if (typeof response.statusCode === "number") {
		details.push(`HTTP ${response.statusCode}`);
	}

	return details.join(" • ");
}

function initialDocumentOperationsState() {
	return {
		documentId: "",
		sourceLabel: "",
		objectKey: "",
		contentType: "",
		metadataKey: "",
		metadataValue: "",
		replace: false,
		status: "idle",
		message: "",
		error: "",
		metadata: null,
		editStatus: "idle",
		editText: "",
		originalText: "",
		editConfirmed: false,
		editMessage: "",
		editError: "",
	};
}

function initialInventoryActionState() {
	return {
		status: "idle",
		documentId: "",
		sourceLabel: "",
		message: "",
		error: "",
	};
}

function initialInventoryCurationState() {
	return {
		documentId: "",
		sourceLabel: "",
		metadataKey: "",
		metadataValue: "",
		replace: false,
		status: "idle",
		message: "",
		error: "",
		metadata: null,
	};
}

function initialInventoryEditState() {
	return {
		documentId: "",
		sourceLabel: "",
		objectKey: "",
		contentType: "",
		status: "idle",
		text: "",
		originalText: "",
		confirmed: false,
		message: "",
		error: "",
	};
}

function initialAssistantProposalState() {
	return {
		action: "create",
		documentId: "",
		objectKey: "",
		contentType: "text/plain; charset=utf-8",
		proposedText: "",
		rationale: "",
		status: "idle",
		message: "",
		error: "",
	};
}

function initialAssistantRevertState() {
	return {
		documentId: "",
		versionMarker: "",
		status: "idle",
		message: "",
		error: "",
	};
}

function initialInventoryScanState() {
	return {
		status: "idle",
		message: "",
		error: "",
		response: null,
	};
}

function metadataEntries(metadata) {
	if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
		return [];
	}

	return Object.entries(metadata).filter(([key]) => key);
}

function formatMetadataValue(value) {
	if (typeof value === "string") {
		return value;
	}
	if (value === null) {
		return "null";
	}
	if (typeof value === "object") {
		try {
			return JSON.stringify(value);
		} catch {
			return String(value);
		}
	}
	return String(value);
}

function createToastFromLifecycleEvent(event) {
	return {
		id: `${event.subject}-${event.documentId}-${event.occurredAt}`,
		title: lifecycleTitle(event.subject),
		description: lifecycleDescription(event),
		tone: lifecycleTone(event.subject),
	};
}

function LifecycleHistoryPanel({ historyState, idleMessage }) {
	return (
		<section className="history-card" aria-live="polite">
			<div className="panel-heading compact">
				<div>
					<h3>Lifecycle history</h3>
					<p>
						{historyState.documentId
							? `${historyState.sourceLabel}${
									historyState.processingVersion
										? ` version ${historyState.processingVersion}`
										: ""
								} recorded in Postgres.`
							: idleMessage}
					</p>
				</div>
				{historyState.status === "loading" ? (
					<span className="status-pill busy">Loading</span>
				) : historyState.status === "ready" ? (
					<span className="status-pill">Loaded</span>
				) : null}
			</div>

			{historyState.error ? <p className="error-text">{historyState.error}</p> : null}
			{historyState.status === "idle" ? (
				<p className="empty-state">Lifecycle events will appear here.</p>
			) : null}
			{historyState.status === "loading" ? (
				<p className="empty-state">Loading lifecycle events...</p>
			) : null}
			{historyState.status === "ready" && historyState.events.length === 0 ? (
				<p className="empty-state">No lifecycle events are recorded for this document yet.</p>
			) : null}

			{historyState.events.length > 0 ? (
				<ol className="history-event-list">
					{historyState.events.map((event) => (
						<li key={event.id} className="history-event">
							<span
								className={`history-event-marker ${lifecycleTone(event.subject)}`}
								aria-hidden="true"
							/>
							<div className="history-event-body">
								<div className="history-event-header">
									<p className="history-event-title">{lifecycleTitle(event.subject)}</p>
									<span className="history-version-pill">
										v{event.processingVersion}
									</span>
								</div>
								<p className="search-result-meta">
									{formatTimestamp(event.occurredAt)}
									{event.createdAt
										? ` • recorded ${formatTimestamp(event.createdAt)}`
										: ""}
								</p>
								{lifecycleHistorySummary(event) ? (
									<p className="history-event-summary">
										{lifecycleHistorySummary(event)}
									</p>
								) : null}
								<details className="history-payload">
									<summary>Payload</summary>
									<pre>{stringifyHistoryPayload(event.payload)}</pre>
								</details>
							</div>
						</li>
					))}
				</ol>
			) : null}
		</section>
	);
}

function App() {
	const pwa = useRegisterSW();
	const topbarRef = useRef(null);
	const footerRef = useRef(null);
	const [topbarHeight, setTopbarHeight] = useState(null);
	const [footerHeight, setFooterHeight] = useState(null);
	useEffect(() => {
		const header = topbarRef.current;
		const measure = () => {
			const height = Math.ceil(header.getBoundingClientRect().height);
			if (height > 0) setTopbarHeight(height);
			const footer = Math.ceil(footerRef.current.getBoundingClientRect().height);
			if (footer > 0) setFooterHeight(footer);
		};
		measure();
		const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
		observer?.observe(header);
		observer?.observe(footerRef.current);
		window.addEventListener("resize", measure);
		return () => {
			observer?.disconnect();
			window.removeEventListener("resize", measure);
		};
	}, []);
	const [page, setPage] = useState(pageFromHash);
	const [authMenuOpen, setAuthMenuOpen] = useState(false);
	const [activeRequest, setActiveRequest] = useState(null);
	const [message, setMessage] = useState("Choose a service call to verify routing.");
	const [error, setError] = useState("");
	const [authStatus, setAuthStatus] = useState(null);
	const [authLoading, setAuthLoading] = useState(true);
	const [authError, setAuthError] = useState("");
	const [authProvider, setAuthProvider] = useState(null);
	const [providerLoading, setProviderLoading] = useState(true);
	const [providerError, setProviderError] = useState("");
	const [documentsTree, setDocumentsTree] = useState({
		bucket: "documents",
		prefix: "",
		breadcrumbs: [],
		entries: [],
	});
	const [documentsLoading, setDocumentsLoading] = useState(false);
	const [documentsError, setDocumentsError] = useState("");
	const [currentPrefix, setCurrentPrefix] = useState("");
	const [selectedDocument, setSelectedDocument] = useState(null);
	const [preview, setPreview] = useState({
		status: "idle",
		kind: "empty",
		text: "",
		url: "",
		contentType: "",
	});
	const [uploadFile, setUploadFile] = useState(null);
	const [uploadName, setUploadName] = useState("");
	const [uploading, setUploading] = useState(false);
	const [uploadMessage, setUploadMessage] = useState("");
	const [uploadError, setUploadError] = useState("");
	const [searchQuery, setSearchQuery] = useState("");
	const [searchPrefix, setSearchPrefix] = useState("");
	const [searchMetadataKey, setSearchMetadataKey] = useState("");
	const [searchMetadataValue, setSearchMetadataValue] = useState("");
	const [searchLoading, setSearchLoading] = useState(false);
	const [searchError, setSearchError] = useState("");
	const [searchResults, setSearchResults] = useState([]);
	const [submittedQuery, setSubmittedQuery] = useState("");
	const [contextState, setContextState] = useState({
		status: "idle",
		query: "",
		context: "",
		citations: [],
		hits: [],
		maxChars: 0,
		truncated: false,
		error: "",
	});
	const [historyState, setHistoryState] = useState({
		status: "idle",
		documentId: "",
		sourceLabel: "",
		processingVersion: 0,
		events: [],
		error: "",
	});
	const [documentOperationsState, setDocumentOperationsState] = useState(
		initialDocumentOperationsState,
	);
	const [inventoryStatusFilter, setInventoryStatusFilter] = useState("");
	const [inventoryDocumentIdFilter, setInventoryDocumentIdFilter] = useState("");
	const [inventoryPrefixFilter, setInventoryPrefixFilter] = useState("");
	const [inventoryMetadataKey, setInventoryMetadataKey] = useState("");
	const [inventoryMetadataValue, setInventoryMetadataValue] = useState("");
	const [inventoryLoading, setInventoryLoading] = useState(false);
	const [inventoryLoaded, setInventoryLoaded] = useState(false);
	const [inventoryError, setInventoryError] = useState("");
	const [inventoryDocuments, setInventoryDocuments] = useState([]);
	const [inventoryActionState, setInventoryActionState] = useState(
		initialInventoryActionState,
	);
	const [inventoryCurationState, setInventoryCurationState] = useState(
		initialInventoryCurationState,
	);
	const [inventoryEditState, setInventoryEditState] = useState(initialInventoryEditState);
	const [inventoryScanState, setInventoryScanState] = useState(initialInventoryScanState);
	const [assistantConversations, setAssistantConversations] = useState([]);
	const [assistantConversationId, setAssistantConversationId] = useState("");
	const [assistantMessages, setAssistantMessages] = useState([]);
	const [assistantMemories, setAssistantMemories] = useState([]);
	const [assistantProposals, setAssistantProposals] = useState([]);
	const [assistantProposalDecisionReasons, setAssistantProposalDecisionReasons] = useState({});
	const [assistantAudits, setAssistantAudits] = useState([]);
	const [assistantInput, setAssistantInput] = useState("");
	const [assistantMemoryText, setAssistantMemoryText] = useState("");
	const [assistantLoading, setAssistantLoading] = useState(false);
	const [assistantError, setAssistantError] = useState("");
	const [assistantProposalState, setAssistantProposalState] = useState(
		initialAssistantProposalState,
	);
	const [assistantRevertState, setAssistantRevertState] = useState(
		initialAssistantRevertState,
	);
	const [toasts, setToasts] = useState([]);
	const [theme, setTheme] = useState(() => {
		if (typeof window === "undefined") {
			return "light";
		}

		const storedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
		if (storedTheme === "light" || storedTheme === "dark") {
			return storedTheme;
		}

		return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
	});
	const authMenuRef = useRef(null);
	const toastTimersRef = useRef(new Map());
  const documentsEnabled = authStatus?.valid === true && !authStatus?.offline;
  useEffect(() => {
    const clear = () => setAuthStatus(null);
    window.addEventListener("worldbuilder-signed-out", clear);
    return () => window.removeEventListener("worldbuilder-signed-out", clear);
  }, []);
  useEffect(() => {
    if (!authStatus?.valid || authStatus.offline) return;
    const sync = () => void syncDevice(onlineApi).catch(() => {});
    const timer = setInterval(sync, 20000);
    window.addEventListener("online", sync);
    sync();
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", sync);
    };
  }, [authStatus?.email, authStatus?.valid, authStatus?.offline]);

	const dismissToast = (toastId) => {
		const timer = toastTimersRef.current.get(toastId);
		if (timer) {
			window.clearTimeout(timer);
			toastTimersRef.current.delete(toastId);
		}
		setToasts((current) => current.filter((toast) => toast.id !== toastId));
	};

	const pushToast = (toast) => {
		setToasts((current) => {
			const next = [...current.filter((item) => item.id !== toast.id), toast];
			return next.slice(-4);
		});
		const existingTimer = toastTimersRef.current.get(toast.id);
		if (existingTimer) {
			window.clearTimeout(existingTimer);
		}
		const timer = window.setTimeout(() => {
			toastTimersRef.current.delete(toast.id);
			setToasts((current) => current.filter((item) => item.id !== toast.id));
		}, TOAST_DISMISS_MS);
		toastTimersRef.current.set(toast.id, timer);
	};

	useEffect(() => {
		document.documentElement.dataset.theme = theme;
		window.localStorage.setItem(THEME_STORAGE_KEY, theme);
	}, [theme]);

	useEffect(() => {
		if (typeof window === "undefined") {
			return undefined;
		}

		const onHashChange = () => {
			setPage(pageFromHash());
		};

		window.addEventListener("hashchange", onHashChange);
		return () => window.removeEventListener("hashchange", onHashChange);
	}, []);

	useEffect(() => {
		if (!preview.url) {
			return undefined;
		}

		return () => {
			URL.revokeObjectURL(preview.url);
		};
	}, [preview.url]);

	useEffect(() => {
		return () => {
			for (const timer of toastTimersRef.current.values()) {
				window.clearTimeout(timer);
			}
			toastTimersRef.current.clear();
		};
	}, []);

	useEffect(() => {
		if (!authMenuOpen) {
			return undefined;
		}

		const handlePointerDown = (event) => {
			if (authMenuRef.current && !authMenuRef.current.contains(event.target)) {
				setAuthMenuOpen(false);
			}
		};

		const handleKeyDown = (event) => {
			if (event.key === "Escape") {
				setAuthMenuOpen(false);
			}
		};

		document.addEventListener("mousedown", handlePointerDown);
		document.addEventListener("keydown", handleKeyDown);
		return () => {
			document.removeEventListener("mousedown", handlePointerDown);
			document.removeEventListener("keydown", handleKeyDown);
		};
	}, [authMenuOpen]);

  const loadAuthStatus = async () => {
    setAuthLoading(true);
    setAuthError("");

    try {
      const status = await fetchAuthStatus();
      if (status?.valid) await bindDeviceAccount(status.email);
      else lockDevice();
      setAuthStatus(status);
    } catch (requestError) {
      if (requestError instanceof TypeError) {
        const cached = offlineIdentity();
        if (cached) {
          setAuthStatus(cached);
          return;
        }
      }
      lockDevice();
      setAuthStatus(null);
      setAuthError(
        requestError instanceof Error
          ? requestError.message
          : "Could not load auth status",
      );
    } finally {
      setAuthLoading(false);
    }
  };

  useEffect(() => {
    if (!authStatus?.offline) return;
    const reconnect = () => void loadAuthStatus();
    window.addEventListener("online", reconnect);
    return () => window.removeEventListener("online", reconnect);
  }, [authStatus?.offline]);

	const loadAuthProviders = async () => {
		setProviderLoading(true);
		setProviderError("");

		try {
			const response = await fetchAuthProviders();
			const googleProvider =
				response?.providers?.find((provider) => provider.id === "google") ?? null;
			setAuthProvider(googleProvider);
		} catch (requestError) {
			setProviderError(
				requestError instanceof Error ? requestError.message : "Could not load auth providers",
			);
		} finally {
			setProviderLoading(false);
		}
	};

	const loadDocuments = async (prefix) => {
		setDocumentsLoading(true);
		setDocumentsError("");

		try {
			const response = await fetchDocumentsTree(prefix);
			setDocumentsTree(response);
		} catch (requestError) {
			setDocumentsError(
				requestError instanceof Error ? requestError.message : "Could not load documents",
			);
		} finally {
			setDocumentsLoading(false);
		}
	};

	useEffect(() => {
		void loadAuthStatus();
		void loadAuthProviders();
	}, []);

	useEffect(() => {
		if (!authLoading && authStatus?.valid && ["", "#/"].includes(window.location.hash)) {
			window.location.hash = "#/worlds";
			setPage("worlds");
		}
	}, [authLoading, authStatus?.valid]);

	useEffect(() => {
		if (
			!authLoading && ((page === "worlds" && !authStatus?.valid) || (!documentsEnabled && ["assistant", "documents", "inventory", "search"].includes(page)))
		) {
			setPage("overview");
			if (typeof window !== "undefined") {
				window.location.hash = "#/";
			}
		}
	}, [documentsEnabled, page, authLoading, authStatus?.valid]);

	useEffect(() => {
		if (page !== "documents" || !documentsEnabled) {
			return;
		}
		void loadDocuments(currentPrefix);
	}, [page, currentPrefix, documentsEnabled]);

	useEffect(() => {
		if (!documentsEnabled || typeof window === "undefined" || typeof EventSource === "undefined") {
			return undefined;
		}

		const stream = new EventSource(apiUrl(DOCUMENT_EVENTS_PATH));
		const handleDocumentEvent = (message) => {
			try {
				const event = JSON.parse(message.data);
				pushToast(createToastFromLifecycleEvent(event));
			} catch {
				// Ignore malformed events so the stream stays alive.
			}
		};

		stream.addEventListener("document", handleDocumentEvent);
		return () => {
			stream.removeEventListener("document", handleDocumentEvent);
			stream.close();
		};
	}, [documentsEnabled]);

	const loadAssistantConversation = async (conversationId) => {
		if (!conversationId) {
			setAssistantConversationId("");
			setAssistantMessages([]);
			setAssistantProposals([]);
			setAssistantAudits([]);
			return;
		}
		setAssistantLoading(true);
		setAssistantError("");
		try {
			const response = await fetchAssistantConversation(conversationId);
			setAssistantConversationId(response?.conversation?.conversationId ?? conversationId);
			setAssistantMessages(response?.messages ?? []);
			setAssistantProposals(response?.proposals ?? []);
			setAssistantAudits(response?.audits ?? []);
		} catch (requestError) {
			setAssistantError(
				requestError instanceof Error ? requestError.message : "Assistant conversation failed",
			);
		} finally {
			setAssistantLoading(false);
		}
	};

	const loadAssistantDashboard = async () => {
		setAssistantLoading(true);
		setAssistantError("");
		try {
			const [conversationResponse, memoryResponse, auditResponse] = await Promise.all([
				fetchAssistantConversations(),
				fetchAssistantMemories(),
				fetchAssistantAudits(assistantConversationId),
			]);
			const conversations = conversationResponse?.conversations ?? [];
			setAssistantConversations(conversations);
			setAssistantMemories(memoryResponse?.memories ?? []);
			setAssistantAudits(auditResponse?.audits ?? []);
			const selectedConversationId =
				assistantConversationId || conversations[0]?.conversationId || "";
			if (selectedConversationId) {
				const detail = await fetchAssistantConversation(selectedConversationId);
				setAssistantConversationId(detail?.conversation?.conversationId ?? selectedConversationId);
				setAssistantMessages(detail?.messages ?? []);
				setAssistantProposals(detail?.proposals ?? []);
				setAssistantAudits(detail?.audits ?? []);
			}
		} catch (requestError) {
			setAssistantError(
				requestError instanceof Error ? requestError.message : "Assistant request failed",
			);
		} finally {
			setAssistantLoading(false);
		}
	};

	useEffect(() => {
		if (page !== "assistant" || !documentsEnabled) {
			return;
		}
		void loadAssistantDashboard();
	}, [page, documentsEnabled]);

	const refreshAssistantConversationSidebars = async (conversationId = assistantConversationId) => {
		if (!conversationId) {
			return;
		}
		const [proposalResponse, auditResponse] = await Promise.all([
			fetchAssistantProposals(conversationId),
			fetchAssistantAudits(conversationId),
		]);
		setAssistantProposals(proposalResponse?.proposals ?? []);
		setAssistantAudits(auditResponse?.audits ?? []);
	};

	const handleAssistantSend = async (event) => {
		event.preventDefault();
		const trimmed = assistantInput.trim();
		if (!trimmed) {
			setAssistantError("Enter a message before sending.");
			return;
		}

		setAssistantLoading(true);
		setAssistantError("");
		try {
			const response = await sendAssistantChat({
				conversationId: assistantConversationId,
				message: trimmed,
				title: trimmed.slice(0, 80),
			});
			const conversationId = response?.conversation?.conversationId ?? assistantConversationId;
			setAssistantConversationId(conversationId);
			setAssistantInput("");
			setAssistantMessages((current) => [
				...current,
				...(response?.userMessage ? [response.userMessage] : []),
				...(response?.reply ? [response.reply] : []),
			]);
			const conversations = await fetchAssistantConversations();
			setAssistantConversations(conversations?.conversations ?? []);
			await refreshAssistantConversationSidebars(conversationId);
		} catch (requestError) {
			setAssistantError(
				requestError instanceof Error ? requestError.message : "Assistant chat failed",
			);
		} finally {
			setAssistantLoading(false);
		}
	};

	const handleAssistantMemorySubmit = async (event) => {
		event.preventDefault();
		const text = assistantMemoryText.trim();
		if (!text) {
			return;
		}
		setAssistantError("");
		try {
			const response = await createAssistantMemory({
				text,
				sourceConversationId: assistantConversationId,
			});
			setAssistantMemoryText("");
			setAssistantMemories((current) => [response.memory, ...current].filter(Boolean));
		} catch (requestError) {
			setAssistantError(
				requestError instanceof Error ? requestError.message : "Memory save failed",
			);
		}
	};

	const handleArchiveAssistantMemory = async (memoryId) => {
		setAssistantError("");
		try {
			await archiveAssistantMemory(memoryId);
			setAssistantMemories((current) =>
				current.filter((memory) => memory.memoryId !== memoryId),
			);
		} catch (requestError) {
			setAssistantError(
				requestError instanceof Error ? requestError.message : "Memory archive failed",
			);
		}
	};

	const handleAssistantProposalSubmit = async (event) => {
		event.preventDefault();
		if (!assistantConversationId) {
			setAssistantProposalState((current) => ({
				...current,
				error: "Start or select a conversation before proposing a file change.",
			}));
			return;
		}
		setAssistantProposalState((current) => ({ ...current, status: "loading", error: "", message: "" }));
		try {
			const response = await createAssistantProposal({
				conversationId: assistantConversationId,
				action: assistantProposalState.action,
				documentId: assistantProposalState.documentId.trim(),
				objectKey: assistantProposalState.objectKey.trim(),
				contentType: assistantProposalState.contentType.trim(),
				proposedText: assistantProposalState.proposedText,
				rationale: assistantProposalState.rationale.trim(),
			});
			setAssistantProposals((current) => [response.proposal, ...current].filter(Boolean));
			setAssistantProposalState({
				...initialAssistantProposalState(),
				status: "success",
				message: "Proposal queued for approval.",
			});
		} catch (requestError) {
			setAssistantProposalState((current) => ({
				...current,
				status: "error",
				error: requestError instanceof Error ? requestError.message : "Proposal failed",
			}));
		}
	};

	const handleAssistantProposalDecision = async (proposalId, action) => {
		setAssistantError("");
		try {
			const body =
				action === "reject"
					? { reason: (assistantProposalDecisionReasons[proposalId] ?? "").trim() }
					: {};
			const response = await decideAssistantProposal(proposalId, action, body);
			setAssistantProposals((current) =>
				current.map((proposal) =>
					proposal.proposalId === proposalId ? response.proposal : proposal,
				),
			);
			setAssistantProposalDecisionReasons((current) => {
				const next = { ...current };
				delete next[proposalId];
				return next;
			});
			await refreshAssistantConversationSidebars();
		} catch (requestError) {
			setAssistantError(
				requestError instanceof Error ? requestError.message : "Proposal decision failed",
			);
		}
	};

	const handleAssistantRevertSubmit = async (event) => {
		event.preventDefault();
		setAssistantRevertState((current) => ({ ...current, status: "loading", error: "", message: "" }));
		try {
			const response = await revertDocument({
				documentId: assistantRevertState.documentId.trim(),
				versionMarker: assistantRevertState.versionMarker.trim(),
				conversationId: assistantConversationId,
			});
			setAssistantRevertState((current) => ({
				...current,
				status: "success",
				message: `Queued revert at processing version ${response?.processingVersion ?? "next"}.`,
			}));
			await refreshAssistantConversationSidebars();
		} catch (requestError) {
			setAssistantRevertState((current) => ({
				...current,
				status: "error",
				error: requestError instanceof Error ? requestError.message : "Revert failed",
			}));
		}
	};

	const stageAssistantRevert = (audit) => {
		setAssistantRevertState({
			documentId: audit.documentId ?? "",
			versionMarker: audit.oldVersionMarker || audit.revertedToVersionMarker || "",
			status: "idle",
			message: "",
			error: "",
		});
	};

	const handleAction = async (action) => {
		setActiveRequest(action.id);
		setError("");

		try {
			const response = await callApi(action);
			setMessage(response?.data ?? "Request completed with no response body.");
		} catch (requestError) {
			setError(
				requestError instanceof Error ? requestError.message : "Unknown request failure",
			);
		} finally {
			setActiveRequest(null);
		}
	};

	const handleGoogleLogin = () => {
		if (!authProvider?.authorizationUrl) {
			return;
		}

		window.location.assign(authProvider.authorizationUrl);
	};

	const handleSignOut = () => {
		lockDevice();
		setAuthStatus(null);
		window.location.assign(SIGN_OUT_PATH);
	};

	const navigateToPage = (nextPage) => {
		setPage(nextPage);
		setAuthMenuOpen(false);
		if (typeof window === "undefined") {
			return;
		}
		window.location.hash =
			nextPage === "worlds" ? "#/worlds" : nextPage === "assistant"
				? "#/assistant"
				: nextPage === "documents"
				? "#/documents"
				: nextPage === "inventory"
					? "#/inventory"
					: nextPage === "search"
						? "#/search"
						: "#/";
	};

	const handleOpenFolder = (prefix) => {
		setSelectedDocument(null);
		setPreview({ status: "idle", kind: "empty", text: "", url: "", contentType: "" });
		setCurrentPrefix(prefix);
	};

	const handleSelectDocument = async (entry) => {
		setSelectedDocument(entry);
		setPreview({
			status: "loading",
			kind: "loading",
			text: "",
			url: "",
			contentType: entry.contentType ?? "",
		});

		try {
			const response = await fetchDocumentObject(entry.objectKey);
			const contentType = response.headers.get("Content-Type") ?? entry.contentType ?? "";
			const blob = await response.blob();

			if (isTextContentType(contentType)) {
				const text = await blob.text();
				setPreview({ status: "ready", kind: "text", text, url: "", contentType });
				return;
			}

			const url = URL.createObjectURL(blob);
			if (contentType.startsWith("image/")) {
				setPreview({ status: "ready", kind: "image", text: "", url, contentType });
				return;
			}
			if (contentType === "application/pdf") {
				setPreview({ status: "ready", kind: "pdf", text: "", url, contentType });
				return;
			}

			setPreview({ status: "ready", kind: "binary", text: "", url, contentType });
		} catch (requestError) {
			setPreview({
				status: "error",
				kind: "error",
				text:
					requestError instanceof Error ? requestError.message : "Could not load preview",
				url: "",
				contentType: entry.contentType ?? "",
			});
		}
	};

	const handleUploadSubmit = async (event) => {
		event.preventDefault();

		if (!uploadFile) {
			setUploadError("Choose a file before uploading.");
			return;
		}

		setUploading(true);
		setUploadError("");
		setUploadMessage("");

		try {
			const response = await uploadDocument(uploadFile, currentPrefix, uploadName.trim());
			setUploadMessage(`Uploaded ${response.objectKey}.`);
			setUploadFile(null);
			setUploadName("");
			const fileInput = event.currentTarget.querySelector('input[type="file"]');
			if (fileInput) {
				fileInput.value = "";
			}
			await loadDocuments(currentPrefix);
		} catch (requestError) {
			setUploadError(requestError instanceof Error ? requestError.message : "Upload failed");
		} finally {
			setUploading(false);
		}
	};

	const buildInventoryRequest = () => {
		const metadataKey = inventoryMetadataKey.trim();
		const metadataValue = inventoryMetadataValue.trim();
		const metadata =
			metadataKey && metadataValue ? { [metadataKey]: metadataValue } : undefined;
		return {
			status: inventoryStatusFilter.trim(),
			documentId: inventoryDocumentIdFilter.trim(),
			prefix: inventoryPrefixFilter.trim(),
			...(metadata ? { metadata } : {}),
			limit: 50,
		};
	};

	const loadInventoryRows = async () => {
		setInventoryLoading(true);
		setInventoryError("");
		setInventoryActionState(initialInventoryActionState());
		setInventoryCurationState(initialInventoryCurationState());
		setInventoryEditState(initialInventoryEditState());

		try {
			const response = await fetchDocumentInventory(buildInventoryRequest());
			setInventoryDocuments(response?.documents ?? []);
			setInventoryLoaded(true);
		} catch (requestError) {
			setInventoryError(
				requestError instanceof Error ? requestError.message : "Inventory request failed",
			);
			setInventoryDocuments([]);
			setInventoryLoaded(true);
		} finally {
			setInventoryLoading(false);
		}
	};

	const handleInventorySubmit = async (event) => {
		event.preventDefault();
		await loadInventoryRows();
	};

	const handleInventoryScanSubmit = async () => {
		setInventoryScanState({
			status: "loading",
			message: "",
			error: "",
			response: null,
		});

		try {
			const response = await scanDocumentsBucket({
				prefix: inventoryPrefixFilter.trim(),
				maxKeys: 50,
			});
			setInventoryScanState({
				status: "success",
				message: `Scanned ${response?.scanned ?? 0} objects; queued ${response?.queued ?? 0}, skipped ${response?.skipped ?? 0}, unsupported ${response?.unsupported ?? 0}, failed ${response?.failed ?? 0}.`,
				error: "",
				response,
			});
			await loadInventoryRows();
		} catch (requestError) {
			setInventoryScanState({
				status: "error",
				message: "",
				error: requestError instanceof Error ? requestError.message : "Bucket scan failed",
				response: null,
			});
		}
	};

	const handleSearchSubmit = async (event) => {
		event.preventDefault();
		const query = searchQuery.trim();
		if (!query) {
			setSearchError("Enter a search phrase first.");
			return;
		}

		setSearchLoading(true);
		setSearchError("");
		setHistoryState({
			status: "idle",
			documentId: "",
			sourceLabel: "",
			processingVersion: 0,
			events: [],
			error: "",
		});
		setDocumentOperationsState(initialDocumentOperationsState());
		setContextState({
			status: "idle",
			query: "",
			context: "",
			citations: [],
			hits: [],
			maxChars: 0,
			truncated: false,
			error: "",
		});

		try {
			const metadataKey = searchMetadataKey.trim();
			const metadataValue = searchMetadataValue.trim();
			const metadata =
				metadataKey && metadataValue ? { [metadataKey]: metadataValue } : undefined;
			const response = await searchDocuments({
				query,
				prefix: searchPrefix.trim(),
				...(metadata ? { metadata } : {}),
				limit: 8,
			});
			setSubmittedQuery(query);
			setSearchResults(response?.hits ?? []);
		} catch (requestError) {
			setSearchError(requestError instanceof Error ? requestError.message : "Search failed");
			setSearchResults([]);
		} finally {
			setSearchLoading(false);
		}
	};

	const handleContextSubmit = async () => {
		const query = searchQuery.trim();
		if (!query) {
			setContextState({
				status: "error",
				query: "",
				context: "",
				citations: [],
				hits: [],
				maxChars: 0,
				truncated: false,
				error: "Enter a search phrase first.",
			});
			return;
		}

		setContextState({
			status: "loading",
			query,
			context: "",
			citations: [],
			hits: [],
			maxChars: 0,
			truncated: false,
			error: "",
		});

		try {
			const metadataKey = searchMetadataKey.trim();
			const metadataValue = searchMetadataValue.trim();
			const metadata =
				metadataKey && metadataValue ? { [metadataKey]: metadataValue } : undefined;
			const response = await fetchDocumentContext({
				query,
				prefix: searchPrefix.trim(),
				...(metadata ? { metadata } : {}),
				limit: 6,
				maxChars: 6000,
			});

			setContextState({
				status: "ready",
				query,
				context: response?.context ?? "",
				citations: response?.citations ?? [],
				hits: response?.hits ?? [],
				maxChars: response?.maxChars ?? 0,
				truncated: response?.truncated === true,
				error: "",
			});
		} catch (requestError) {
			setContextState({
				status: "error",
				query,
				context: "",
				citations: [],
				hits: [],
				maxChars: 0,
				truncated: false,
				error:
					requestError instanceof Error ? requestError.message : "Context request failed",
			});
		}
	};

	const loadDocumentHistory = async (documentId, sourceLabel, processingVersion = 0) => {
		setHistoryState({
			status: "loading",
			documentId,
			sourceLabel,
			processingVersion,
			events: [],
			error: "",
		});

		try {
			const response = await fetchDocumentHistory({
				documentId,
				...(processingVersion > 0 ? { processingVersion } : {}),
				limit: 20,
			});
			setHistoryState({
				status: "ready",
				documentId,
				sourceLabel,
				processingVersion,
				events: response?.events ?? [],
				error: "",
			});
		} catch (requestError) {
			setHistoryState({
				status: "error",
				documentId,
				sourceLabel,
				processingVersion,
				events: [],
				error: requestError instanceof Error ? requestError.message : "History request failed",
			});
		}
	};

	const handleLoadHistory = async (result) => {
		const documentId = result?.documentId?.trim();
		if (!documentId) {
			return;
		}

		await loadDocumentHistory(documentId, result.objectKey || documentId);
	};

	const handleStartDocumentOperations = (result) => {
		const documentId = result?.documentId?.trim();
		if (!documentId) {
			return;
		}

		const sourceLabel = result.objectKey || documentId;
		setDocumentOperationsState({
			...initialDocumentOperationsState(),
			documentId,
			sourceLabel,
			objectKey: result.objectKey ?? "",
			contentType: result.contentType ?? "",
			metadata: result.metadata ?? null,
		});
	};

	const handleCurationSubmit = async (event) => {
		event.preventDefault();

		const documentId = documentOperationsState.documentId.trim();
		const metadataKey = documentOperationsState.metadataKey.trim();
		const metadataValue = documentOperationsState.metadataValue.trim();
		if (!documentId) {
			setDocumentOperationsState((current) => ({
				...current,
				status: "error",
				error: "Select a search result first.",
				message: "",
			}));
			return;
		}
		if (!metadataKey || !metadataValue) {
			setDocumentOperationsState((current) => ({
				...current,
				status: "error",
				error: "Enter a metadata key and value.",
				message: "",
			}));
			return;
		}

		setDocumentOperationsState((current) => ({
			...current,
			status: "loading",
			error: "",
			message: "",
		}));

		try {
			const response = await updateDocumentCuration({
				documentId,
				metadata: { [metadataKey]: metadataValue },
				replace: documentOperationsState.replace,
			});
			const fallbackMetadata = documentOperationsState.replace
				? { [metadataKey]: metadataValue }
				: {
						...(documentOperationsState.metadata ?? {}),
						[metadataKey]: metadataValue,
					};
			const nextMetadata = response?.metadata ?? fallbackMetadata;

			setSearchResults((results) =>
				results.map((result) =>
					result.documentId === documentId ? { ...result, metadata: nextMetadata } : result,
				),
			);
			setDocumentOperationsState((current) => ({
				...current,
				metadataKey: "",
				metadataValue: "",
				replace: false,
				status: "success",
				message: `Updated metadata for ${current.sourceLabel || documentId}.`,
				error: "",
				metadata: nextMetadata,
			}));
		} catch (requestError) {
			setDocumentOperationsState((current) => ({
				...current,
				status: "error",
				error: requestError instanceof Error ? requestError.message : "Metadata update failed",
				message: "",
			}));
		}
	};

	const handleReprocessSubmit = async () => {
		const documentId = documentOperationsState.documentId.trim();
		if (!documentId) {
			setDocumentOperationsState((current) => ({
				...current,
				status: "error",
				error: "Select a search result first.",
				message: "",
			}));
			return;
		}

		setDocumentOperationsState((current) => ({
			...current,
			status: "loading",
			error: "",
			message: "",
		}));

		try {
			const response = await reprocessDocument({ documentId });
			const queuedProcessingVersion =
				typeof response?.processingVersion === "number" ? response.processingVersion : 0;
			const version =
				queuedProcessingVersion > 0
					? `processing version ${queuedProcessingVersion}`
					: "a new processing version";
			setDocumentOperationsState((current) => ({
				...current,
				status: "success",
				message: `Queued ${version} for ${current.sourceLabel || documentId}.`,
				error: "",
			}));
			if (queuedProcessingVersion > 0) {
				await loadDocumentHistory(
					documentId,
					documentOperationsState.sourceLabel || documentId,
					queuedProcessingVersion,
				);
			}
		} catch (requestError) {
			setDocumentOperationsState((current) => ({
				...current,
				status: "error",
				error: requestError instanceof Error ? requestError.message : "Reprocess request failed",
				message: "",
			}));
		}
	};

	const handleInventoryReprocess = async (inventoryDocument) => {
		const documentId = inventoryDocument?.documentId?.trim();
		if (!documentId) {
			return;
		}

		const sourceLabel = inventoryDocument.objectKey || documentId;
		setInventoryActionState({
			status: "loading",
			documentId,
			sourceLabel,
			message: "",
			error: "",
		});

		try {
			const response = await reprocessDocument({ documentId });
			const queuedProcessingVersion =
				typeof response?.processingVersion === "number" ? response.processingVersion : 0;
			const version =
				queuedProcessingVersion > 0
					? `processing version ${queuedProcessingVersion}`
					: "a new processing version";

			if (queuedProcessingVersion > 0) {
				setInventoryDocuments((documents) =>
					documents.map((entry) =>
						entry.documentId === documentId
							? {
									...entry,
									desiredProcessingVersion: Math.max(
										entry.desiredProcessingVersion ?? 0,
										queuedProcessingVersion,
									),
								}
							: entry,
					),
				);
			}

			setInventoryActionState({
				status: "success",
				documentId,
				sourceLabel,
				message: `Queued ${version} for ${sourceLabel}.`,
				error: "",
			});

			if (queuedProcessingVersion > 0) {
				await loadDocumentHistory(documentId, sourceLabel, queuedProcessingVersion);
			}
		} catch (requestError) {
			setInventoryActionState({
				status: "error",
				documentId,
				sourceLabel,
				message: "",
				error:
					requestError instanceof Error ? requestError.message : "Reprocess request failed",
			});
		}
	};

	const handleStartInventoryCuration = (inventoryDocument) => {
		const documentId = inventoryDocument?.documentId?.trim();
		if (!documentId) {
			return;
		}

		setInventoryCurationState({
			...initialInventoryCurationState(),
			documentId,
			sourceLabel: inventoryDocument.objectKey || documentId,
			metadata: inventoryDocument.metadata ?? null,
		});
	};

	const handleInventoryCurationSubmit = async (event) => {
		event.preventDefault();

		const documentId = inventoryCurationState.documentId.trim();
		const metadataKey = inventoryCurationState.metadataKey.trim();
		const metadataValue = inventoryCurationState.metadataValue.trim();
		if (!documentId) {
			setInventoryCurationState((current) => ({
				...current,
				status: "error",
				error: "Select an inventory row first.",
				message: "",
			}));
			return;
		}
		if (!metadataKey || !metadataValue) {
			setInventoryCurationState((current) => ({
				...current,
				status: "error",
				error: "Enter a metadata key and value.",
				message: "",
			}));
			return;
		}

		setInventoryCurationState((current) => ({
			...current,
			status: "loading",
			error: "",
			message: "",
		}));

		try {
			const response = await updateDocumentCuration({
				documentId,
				metadata: { [metadataKey]: metadataValue },
				replace: inventoryCurationState.replace,
			});
			const fallbackMetadata = inventoryCurationState.replace
				? { [metadataKey]: metadataValue }
				: {
						...(inventoryCurationState.metadata ?? {}),
						[metadataKey]: metadataValue,
					};
			const nextMetadata = response?.metadata ?? fallbackMetadata;

			setInventoryDocuments((documents) =>
				documents.map((document) =>
					document.documentId === documentId
						? { ...document, metadata: nextMetadata }
						: document,
				),
			);
			setSearchResults((results) =>
				results.map((result) =>
					result.documentId === documentId ? { ...result, metadata: nextMetadata } : result,
				),
			);
			setDocumentOperationsState((current) =>
				current.documentId === documentId
					? { ...current, metadata: nextMetadata }
					: current,
			);
			setInventoryCurationState((current) => ({
				...current,
				metadataKey: "",
				metadataValue: "",
				replace: false,
				status: "success",
				message: `Updated metadata for ${current.sourceLabel || documentId}.`,
				error: "",
				metadata: nextMetadata,
			}));
		} catch (requestError) {
			setInventoryCurationState((current) => ({
				...current,
				status: "error",
				error: requestError instanceof Error ? requestError.message : "Metadata update failed",
				message: "",
			}));
		}
	};

	const handleStartInventoryEdit = (inventoryDocument) => {
		const documentId = inventoryDocument?.documentId?.trim();
		if (!documentId || !inventoryDocument.objectKey) {
			return;
		}

		setInventoryEditState({
			...initialInventoryEditState(),
			documentId,
			sourceLabel: inventoryDocument.objectKey || documentId,
			objectKey: inventoryDocument.objectKey,
			contentType: inventoryDocument.contentType ?? "",
		});
	};

	const handleLoadInventoryEditableText = async () => {
		if (!inventoryEditState.objectKey) {
			return;
		}

		setInventoryEditState((current) => ({
			...current,
			status: "loading",
			error: "",
			message: "",
			confirmed: false,
		}));

		try {
			const response = await fetchDocumentObject(inventoryEditState.objectKey);
			const text = await response.text();
			setInventoryEditState((current) => ({
				...current,
				status: "ready",
				text,
				originalText: text,
				confirmed: false,
				message: "",
				error: "",
			}));
		} catch (requestError) {
			setInventoryEditState((current) => ({
				...current,
				status: "error",
				error: requestError instanceof Error ? requestError.message : "Text load failed",
				message: "",
			}));
		}
	};

	const handleInventoryEditTextSubmit = async (event) => {
		event.preventDefault();

		const documentId = inventoryEditState.documentId.trim();
		if (!documentId || !inventoryEditState.objectKey) {
			setInventoryEditState((current) => ({
				...current,
				status: "error",
				error: "Select a text inventory row first.",
				message: "",
			}));
			return;
		}
		if (inventoryEditState.status !== "ready") {
			setInventoryEditState((current) => ({
				...current,
				status: "error",
				error: "Load the current text before saving an edit.",
				message: "",
			}));
			return;
		}
		if (!inventoryEditState.confirmed) {
			setInventoryEditState((current) => ({
				...current,
				status: "ready",
				error: "Confirm the raw text overwrite before saving.",
				message: "",
			}));
			return;
		}
		if (inventoryEditState.text === inventoryEditState.originalText) {
			setInventoryEditState((current) => ({
				...current,
				status: "ready",
				error: "Change the text before saving.",
				message: "",
			}));
			return;
		}

		setInventoryEditState((current) => ({
			...current,
			status: "saving",
			error: "",
			message: "",
		}));

		try {
			const response = await editTextDocument({
				documentId,
				text: inventoryEditState.text,
				contentType: inventoryEditState.contentType || "text/plain; charset=utf-8",
			});
			const queuedProcessingVersion =
				typeof response?.processingVersion === "number" ? response.processingVersion : 0;
			const version =
				queuedProcessingVersion > 0
					? `processing version ${queuedProcessingVersion}`
					: "a new processing version";

			if (queuedProcessingVersion > 0) {
				setInventoryDocuments((documents) =>
					documents.map((entry) =>
						entry.documentId === documentId
							? {
									...entry,
									desiredProcessingVersion: Math.max(
										entry.desiredProcessingVersion ?? 0,
										queuedProcessingVersion,
									),
								}
							: entry,
					),
				);
			}

			setInventoryEditState((current) => ({
				...current,
				status: "ready",
				originalText: current.text,
				confirmed: false,
				message: `Queued text edit as ${version}.`,
				error: "",
			}));

			if (queuedProcessingVersion > 0) {
				await loadDocumentHistory(
					documentId,
					inventoryEditState.sourceLabel || documentId,
					queuedProcessingVersion,
				);
			}
		} catch (requestError) {
			setInventoryEditState((current) => ({
				...current,
				status: "error",
				error: requestError instanceof Error ? requestError.message : "Text edit failed",
				message: "",
			}));
		}
	};

	const handleLoadEditableText = async () => {
		if (!documentOperationsState.objectKey) {
			return;
		}

		setDocumentOperationsState((current) => ({
			...current,
			editStatus: "loading",
			editError: "",
			editMessage: "",
			editConfirmed: false,
		}));

		try {
			const response = await fetchDocumentObject(documentOperationsState.objectKey);
			const text = await response.text();
			setDocumentOperationsState((current) => ({
				...current,
				editStatus: "ready",
				editText: text,
				originalText: text,
				editConfirmed: false,
				editMessage: "",
				editError: "",
			}));
		} catch (requestError) {
			setDocumentOperationsState((current) => ({
				...current,
				editStatus: "error",
				editError: requestError instanceof Error ? requestError.message : "Text load failed",
				editMessage: "",
			}));
		}
	};

	const handleEditTextSubmit = async (event) => {
		event.preventDefault();

		const documentId = documentOperationsState.documentId.trim();
		if (!documentId || !documentOperationsState.objectKey) {
			setDocumentOperationsState((current) => ({
				...current,
				editStatus: "error",
				editError: "Select a text search result first.",
				editMessage: "",
			}));
			return;
		}
		if (documentOperationsState.editStatus !== "ready") {
			setDocumentOperationsState((current) => ({
				...current,
				editStatus: "error",
				editError: "Load the current text before saving an edit.",
				editMessage: "",
			}));
			return;
		}
		if (!documentOperationsState.editConfirmed) {
			setDocumentOperationsState((current) => ({
				...current,
				editStatus: "ready",
				editError: "Confirm the raw text overwrite before saving.",
				editMessage: "",
			}));
			return;
		}
		if (documentOperationsState.editText === documentOperationsState.originalText) {
			setDocumentOperationsState((current) => ({
				...current,
				editStatus: "ready",
				editError: "Change the text before saving.",
				editMessage: "",
			}));
			return;
		}

		setDocumentOperationsState((current) => ({
			...current,
			editStatus: "saving",
			editError: "",
			editMessage: "",
		}));

		try {
			const response = await editTextDocument({
				documentId,
				text: documentOperationsState.editText,
				contentType: documentOperationsState.contentType || "text/plain; charset=utf-8",
			});
			const queuedProcessingVersion =
				typeof response?.processingVersion === "number" ? response.processingVersion : 0;
			const version =
				queuedProcessingVersion > 0
					? `processing version ${queuedProcessingVersion}`
					: "a new processing version";
			setDocumentOperationsState((current) => ({
				...current,
				editStatus: "ready",
				originalText: current.editText,
				editConfirmed: false,
				editMessage: `Queued text edit as ${version}.`,
				editError: "",
			}));
			if (queuedProcessingVersion > 0) {
				await loadDocumentHistory(
					documentId,
					documentOperationsState.sourceLabel || documentId,
					queuedProcessingVersion,
				);
			}
		} catch (requestError) {
			setDocumentOperationsState((current) => ({
				...current,
				editStatus: "error",
				editError: requestError instanceof Error ? requestError.message : "Text edit failed",
				editMessage: "",
			}));
		}
	};

	const documentOperationMetadataEntries = metadataEntries(documentOperationsState.metadata);
	const inventoryCurationMetadataEntries = metadataEntries(inventoryCurationState.metadata);
	const canEditSelectedDocument =
		documentOperationsState.objectKey &&
		isTextContentType(documentOperationsState.contentType);
	const canEditInventoryDocument =
		inventoryEditState.objectKey && isTextContentType(inventoryEditState.contentType);
	const currentAssistantConversation =
		assistantConversations.find(
			(conversation) => conversation.conversationId === assistantConversationId,
		) ?? null;
	const pendingAssistantProposals = assistantProposals.filter(
		(proposal) => proposal.status === "pending",
	);

	const documentTools = (
					<details className="document-tools-menu" open={page !== "worlds"}><summary>Document tools</summary><div className="document-tools-items">
					<button
						type="button"
						className={`topbar-tab ${page === "overview" ? "active" : ""}`}
						onClick={() => navigateToPage("overview")}
					>
						Overview
					</button>

					{documentsEnabled ? (
						<button
							type="button"
							className={`topbar-tab ${page === "assistant" ? "active" : ""}`}
							onClick={() => navigateToPage("assistant")}
						>
							Document assistant
						</button>
					) : null}
					{documentsEnabled ? (
						<button
							type="button"
							className={`topbar-tab ${page === "search" ? "active" : ""}`}
							onClick={() => navigateToPage("search")}
						>
							Search
						</button>
					) : null}
					{documentsEnabled ? (
						<button
							type="button"
							className={`topbar-tab ${page === "inventory" ? "active" : ""}`}
							onClick={() => navigateToPage("inventory")}
						>
							Inventory
						</button>
					) : null}
					{documentsEnabled ? (
						<button
							type="button"
							className={`topbar-tab ${page === "documents" ? "active" : ""}`}
							onClick={() => navigateToPage("documents")}
						>
							Documents
						</button>
					) : null}
					</div></details>
	);

	return (
		<main className={`app-shell ${page === "worlds" && authStatus?.valid ? "world-shell" : ""}`} style={{ "--shell-topbar-height": topbarHeight ? `${topbarHeight}px` : undefined, "--shell-footer-height": footerHeight ? `${footerHeight}px` : undefined }}>
			<div className="toast-stack" role="status" aria-live="polite" aria-label="Document notifications">
				{toasts.map((toast) => (
					<article key={toast.id} className={`toast-card ${toast.tone}`}>
						<div>
							<p className="toast-title">{toast.title}</p>
							<p className="toast-copy">{toast.description}</p>
						</div>
						<button
							type="button"
							className="toast-dismiss"
							aria-label={`Dismiss ${toast.title}`}
							onClick={() => dismissToast(toast.id)}
						>
							Close
						</button>
					</article>
				))}
			</div>

			<header className="topbar" ref={topbarRef}>
				<div className="topbar-brand">
					<div className="brand-mark" aria-hidden="true">
						W
					</div>
					<div className="brand-copy">
						<p className="brand-label">Worldbuilder</p>
						<p className="brand-subtitle">Worlds, stories and shared canon</p>
					</div>
				</div>

				<nav className="topbar-nav" aria-label="Primary">
					{page === "worlds" && authStatus?.valid ? <><div id="world-header-tools" /><div id="world-header-search" /></> : null}
				{authStatus?.valid ? <button type="button" className="topbar-tab worlds-link" title="Browse all worlds" aria-label="Worlds" onClick={() => navigateToPage("worlds")}>
						<svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M12 6Q7 3 2 5V20Q7 18 12 21Q17 18 22 20V5Q17 3 12 6V21"/></svg>
						<span>Worlds</span>
					</button> : null}
					{page !== "worlds" && documentTools}
				</nav>

				<div className="topbar-actions">
					<div className="auth-menu" ref={authMenuRef}>
						<button
							type="button"
							className="auth-toggle"
							aria-label="Authentication menu"
							aria-expanded={authMenuOpen}
							onClick={() => setAuthMenuOpen((value) => !value)}
						>
							<span
								className={`status-dot ${authTone(authStatus, authLoading)}`}
								aria-hidden="true"
							/>
							<span className="auth-toggle-label">{authLabel(authStatus, authLoading)}</span>
							<span className="auth-avatar" aria-hidden="true">
								{authInitial(authStatus)}
							</span>
						</button>

						{authMenuOpen ? (
							<div className="auth-popover">
								<div className="auth-popover-header">
									<div>
										<p className="popover-title">Authentication</p>
										<p className="popover-subtitle">{authSummary(authStatus)}</p>
									</div>
									<button
										type="button"
										className="theme-toggle"
										onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
										aria-pressed={theme === "dark"}
									>
										{theme === "dark" ? "Use Light Mode" : "Use Dark Mode"}
									</button>
								</div>

								{page === "worlds" && documentTools}

								<div className="auth-meta-grid">
									<div className="auth-meta-card">
										<p className="meta-label">Mode</p>
										<p className="meta-value">{authStatus?.mode ?? "loading"}</p>
									</div>
									<div className="auth-meta-card">
										<p className="meta-label">Valid user</p>
										<p className="meta-value">
											{authStatus ? String(authStatus.valid) : "loading"}
										</p>
									</div>
									<div className="auth-meta-card auth-meta-wide">
										<p className="meta-label">Authenticated email</p>
										<p className="meta-value">
											{authStatus?.email || "No email present"}
										</p>
									</div>
								</div>

								<p className="auth-supporting-copy">{providerSummary(authProvider)}</p>
								<p className="auth-supporting-copy">
									Labiraus MCP access also accepts trusted client-certificate
									authentication.
								</p>

								{authStatus?.invalidReason ? (
									<p className="error-text">Reason: {authStatus.invalidReason}</p>
								) : null}
								{authError ? (
									<p className="error-text">Status request failed: {authError}</p>
								) : null}
								{providerError ? (
									<p className="error-text">Provider request failed: {providerError}</p>
								) : null}

								{authStatus?.valid && <WorldDevice pwa={pwa} />}
								<div className="auth-menu-actions">
									{authStatus?.valid ? (
										<button
											type="button"
											className="menu-action danger"
											onClick={handleSignOut}
										>
											Sign Out
										</button>
									) : (
										<button
											type="button"
											className="menu-action primary"
											onClick={handleGoogleLogin}
											disabled={providerLoading || !authProvider?.configured}
										>
											{authProvider ? `Sign In With ${authProvider.name}` : "Sign In"}
										</button>
									)}
									<button
										type="button"
										className="menu-action"
										onClick={() => {
											void loadAuthStatus();
											void loadAuthProviders();
										}}
										disabled={authLoading || providerLoading}
									>
										Refresh Auth
									</button>
								</div>
							</div>
						) : null}
					</div>
				</div>
			</header>

			<div className="workspace">
				{page === "worlds" && authStatus?.valid ? <Worldbuilder key={authStatus.email} email={authStatus.email}/> : page === "overview" ? (
					<section className="workspace-shell">
						<header className="workspace-header">
							<div>
								<p className="workspace-eyebrow">Overview</p>
								<h1>Inspect the deployed Labiraus surface.</h1>
								<p className="workspace-intro">
									Use the same browser entrypoint your operators see to confirm
									identity, route wiring, and the public API behavior that sits
									alongside the MCP server.
								</p>
							</div>
							<div className="header-badge-card">
								<p className="meta-label">Current auth state</p>
								<p className="header-badge-value">{authLabel(authStatus, authLoading)}</p>
								<p className="header-badge-copy">{authSummary(authStatus)}</p>
							</div>
						</header>

						<div className="summary-grid">
							<div className="summary-card">
								<p className="meta-label">Browser identity</p>
								<p className="summary-value">
									{authStatus?.email || "Authenticate to unlock document browsing"}
								</p>
								<p className="summary-copy">
									The `ui` and `external` surfaces sit behind the shared browser
									login path on `mcp.labiraus.com`.
								</p>
							</div>
							<div className="summary-card">
								<p className="meta-label">Documents tab</p>
								<p className="summary-value">
									{documentsEnabled ? "Available" : "Hidden until sign-in"}
								</p>
								<p className="summary-copy">
									The MinIO-backed browser stays in the header only for recognized
									users.
								</p>
							</div>
							<div className="summary-card">
								<p className="meta-label">MCP access</p>
								<p className="summary-value">Google bearer or client certificate</p>
								<p className="summary-copy">
									The same deployment also supports authenticated MCP clients with
									direct storage access paths.
								</p>
							</div>
						</div>

						<div className="content-grid">
							<section className="content-panel">
								<div className="panel-heading">
									<div>
										<h2>Service checks</h2>
										<p>Run a routed request and inspect the latest result.</p>
									</div>
									<span className={`status-pill ${activeRequest ? "busy" : ""}`}>
										{activeRequest ? "Request in progress" : "Idle"}
									</span>
								</div>

								<div className="actions-grid">
									{actions.map((action) => (
										<button
											key={action.id}
											type="button"
											className="action-card"
											onClick={() => handleAction(action)}
											disabled={Boolean(activeRequest)}
										>
											<span>{action.label}</span>
											<small>{action.description}</small>
										</button>
									))}
								</div>
							</section>

							<section className="response-panel" aria-live="polite">
								<p className="meta-label">Latest response</p>
								<p className="response-value">{message}</p>
								{error ? <p className="error-text">Request failed: {error}</p> : null}
							</section>
						</div>
					</section>
				) : page === "assistant" ? (
					<section className="workspace-shell">
						<header className="workspace-header">
							<div>
								<p className="workspace-eyebrow">Assistant</p>
								<h1>Talk to Labiraus.</h1>
								<p className="workspace-intro">
									Use a saved conversation trail to query RAG context, approve memories,
									and gate file changes before they touch the documents bucket.
								</p>
							</div>
							<div className="header-badge-card">
								<p className="meta-label">Assistant state</p>
								<p className="header-badge-value">
									{assistantLoading ? "Working" : currentAssistantConversation?.title || "Ready"}
								</p>
								<p className="header-badge-copy">
									{pendingAssistantProposals.length} pending file proposal
									{pendingAssistantProposals.length === 1 ? "" : "s"}.
								</p>
							</div>
						</header>

						<div className="assistant-layout">
							<aside className="assistant-sidebar">
								<div className="panel-heading compact">
									<div>
										<h3>Conversations</h3>
										<p>{assistantConversations.length} saved trails</p>
									</div>
									<button
										type="button"
										className="inline-button"
										onClick={() => {
											setAssistantConversationId("");
											setAssistantMessages([]);
											setAssistantProposals([]);
											setAssistantAudits([]);
										}}
									>
										New
									</button>
								</div>
								<div className="conversation-list">
									{assistantConversations.map((conversation) => (
										<button
											type="button"
											key={conversation.conversationId}
											className={`conversation-row ${
												conversation.conversationId === assistantConversationId ? "active" : ""
											}`}
											onClick={() => void loadAssistantConversation(conversation.conversationId)}
										>
											<span>{conversation.title || "New conversation"}</span>
											<small>{formatTimestamp(conversation.updatedAt)}</small>
										</button>
									))}
									{assistantConversations.length === 0 ? (
										<p className="empty-state">No conversations yet.</p>
									) : null}
								</div>

								<form className="assistant-memory-form" onSubmit={handleAssistantMemorySubmit}>
									<label className="field-group">
										<span>Approved memory</span>
										<textarea
											rows={3}
											value={assistantMemoryText}
											onChange={(event) => setAssistantMemoryText(event.target.value)}
											placeholder="Remember that..."
										/>
									</label>
									<button type="submit" className="menu-action primary">
										Save Memory
									</button>
								</form>

								<div className="memory-list">
									{assistantMemories.map((memory) => (
										<article key={memory.memoryId} className="memory-row">
											<p>{memory.text}</p>
											<button
												type="button"
												className="inline-button"
												onClick={() => void handleArchiveAssistantMemory(memory.memoryId)}
											>
												Archive
											</button>
										</article>
									))}
								</div>
							</aside>

							<section className="assistant-chat-panel">
								<div className="panel-heading compact">
									<div>
										<h3>{currentAssistantConversation?.title || "Current conversation"}</h3>
										<p>{assistantMessages.length} messages</p>
									</div>
									<button
										type="button"
										className="inline-button"
										onClick={() => void loadAssistantDashboard()}
										disabled={assistantLoading}
									>
										Refresh
									</button>
								</div>

								{assistantError ? <p className="error-text">{assistantError}</p> : null}

								<div className="assistant-message-list" aria-live="polite">
									{assistantMessages.map((entry) => (
										<article
											key={entry.messageId}
											className={`assistant-message ${entry.role === "user" ? "user" : "assistant"}`}
										>
											<p className="assistant-message-role">{entry.role}</p>
											<p className="assistant-message-content">{entry.content}</p>
											{entry.citations?.length > 0 ? (
												<div className="context-citations compact">
													<p className="meta-label">Citations</p>
													<ol>
														{entry.citations.map((citation, index) => (
															<li key={`${entry.messageId}-citation-${index}`}>
																<span className="citation-code">
																	{citation.reference || citation.label || `[${index + 1}]`}
																</span>
																<span>{citationLabel({ citation })}</span>
															</li>
														))}
													</ol>
												</div>
											) : null}
										</article>
									))}
									{assistantMessages.length === 0 ? (
										<p className="empty-state">Send a message to start a saved trail.</p>
									) : null}
								</div>

								<form className="assistant-compose" onSubmit={handleAssistantSend}>
									<label className="field-group">
										<span>Message</span>
										<textarea
											rows={5}
											value={assistantInput}
											onChange={(event) => setAssistantInput(event.target.value)}
											placeholder="Which runbook explains kubeconfig refresh?"
										/>
									</label>
									<button type="submit" className="menu-action primary" disabled={assistantLoading}>
										{assistantLoading ? "Sending..." : "Send"}
									</button>
								</form>
							</section>

							<aside className="assistant-tools-panel">
								<section className="document-actions-card">
									<div className="panel-heading compact">
										<div>
											<h3>File proposals</h3>
											<p>Create or edit text documents after approval.</p>
										</div>
									</div>
									<form className="document-actions-form" onSubmit={handleAssistantProposalSubmit}>
										<label className="field-group">
											<span>Action</span>
											<select
												value={assistantProposalState.action}
												onChange={(event) =>
													setAssistantProposalState((current) => ({
														...current,
														action: event.target.value,
													}))
												}
											>
												<option value="create">Create text file</option>
												<option value="edit">Edit text file</option>
											</select>
										</label>
										<label className="field-group">
											<span>Object key</span>
											<input
												value={assistantProposalState.objectKey}
												onChange={(event) =>
													setAssistantProposalState((current) => ({
														...current,
														objectKey: event.target.value,
													}))
												}
												placeholder="notes/new-file.md"
											/>
										</label>
										<label className="field-group">
											<span>Document ID</span>
											<input
												value={assistantProposalState.documentId}
												onChange={(event) =>
													setAssistantProposalState((current) => ({
														...current,
														documentId: event.target.value,
													}))
												}
												placeholder="required for edit"
											/>
										</label>
										<label className="field-group">
											<span>Content type</span>
											<input
												value={assistantProposalState.contentType}
												onChange={(event) =>
													setAssistantProposalState((current) => ({
														...current,
														contentType: event.target.value,
													}))
												}
											/>
										</label>
										<label className="field-group">
											<span>Proposed text</span>
											<textarea
												rows={8}
												value={assistantProposalState.proposedText}
												onChange={(event) =>
													setAssistantProposalState((current) => ({
														...current,
														proposedText: event.target.value,
													}))
												}
											/>
										</label>
										<label className="field-group">
											<span>Rationale</span>
											<input
												value={assistantProposalState.rationale}
												onChange={(event) =>
													setAssistantProposalState((current) => ({
														...current,
														rationale: event.target.value,
													}))
												}
											/>
										</label>
										<button
											type="submit"
											className="menu-action primary"
											disabled={assistantProposalState.status === "loading"}
										>
											Create Proposal
										</button>
										{assistantProposalState.error ? (
											<p className="error-text">{assistantProposalState.error}</p>
										) : null}
										{assistantProposalState.message ? (
											<p className="success-text">{assistantProposalState.message}</p>
										) : null}
									</form>

									<div className="proposal-list">
										{assistantProposals.map((proposal) => (
											<article key={proposal.proposalId} className="proposal-row">
												<div className="inventory-row-header">
													<div>
														<p className="search-result-title">{proposal.objectKey}</p>
														<p className="search-result-meta">
															{proposal.action} • {proposal.status}
														</p>
													</div>
													<span className={`status-pill ${statusClass(proposal.status)}`}>
														{proposal.status}
													</span>
												</div>
												<p className="search-result-text">{proposal.rationale}</p>
												{proposalDecisionDetails(proposal) ? (
													<p className="search-result-meta">
														{proposalDecisionDetails(proposal)}
													</p>
												) : null}
												{proposal.status === "pending" ? (
													<>
														<label className="field-group compact-field">
															<span>Rejection reason</span>
															<input
																aria-label={`Rejection reason for ${proposal.objectKey}`}
																value={assistantProposalDecisionReasons[proposal.proposalId] ?? ""}
																onChange={(event) =>
																	setAssistantProposalDecisionReasons((current) => ({
																		...current,
																		[proposal.proposalId]: event.target.value,
																	}))
																}
																placeholder="Optional audit note"
															/>
														</label>
														<div className="document-actions-row">
															<button
																type="button"
																className="menu-action primary"
																onClick={() =>
																	void handleAssistantProposalDecision(
																		proposal.proposalId,
																		"approve",
																	)
																}
															>
																Approve
															</button>
															<button
																type="button"
																className="menu-action danger"
																onClick={() =>
																	void handleAssistantProposalDecision(
																		proposal.proposalId,
																		"reject",
																	)
																}
															>
																Reject
															</button>
														</div>
													</>
												) : null}
											</article>
										))}
									</div>
								</section>

								<section className="document-actions-card">
									<div className="panel-heading compact">
										<div>
											<h3>Audit and revert</h3>
											<p>{assistantAudits.length} recorded document changes</p>
										</div>
									</div>
									<form className="document-actions-form" onSubmit={handleAssistantRevertSubmit}>
										<label className="field-group">
											<span>Document ID</span>
											<input
												value={assistantRevertState.documentId}
												onChange={(event) =>
													setAssistantRevertState((current) => ({
														...current,
														documentId: event.target.value,
													}))
												}
											/>
										</label>
										<label className="field-group">
											<span>Version marker</span>
											<input
												value={assistantRevertState.versionMarker}
												onChange={(event) =>
													setAssistantRevertState((current) => ({
														...current,
														versionMarker: event.target.value,
													}))
												}
											/>
										</label>
										<button
											type="submit"
											className="menu-action primary"
											disabled={assistantRevertState.status === "loading"}
										>
											Queue Revert
										</button>
										{assistantRevertState.error ? (
											<p className="error-text">{assistantRevertState.error}</p>
										) : null}
										{assistantRevertState.message ? (
											<p className="success-text">{assistantRevertState.message}</p>
										) : null}
									</form>
									<div className="audit-list">
										{assistantAudits.map((audit) => (
											<article key={audit.auditId} className="audit-row">
												<p className="search-result-title">{audit.objectKey || audit.documentId}</p>
												<p className="search-result-meta">
													{audit.action} • v{audit.processingVersion} •{" "}
													{formatTimestamp(audit.createdAt)}
												</p>
												<p className="search-result-meta">
													old {audit.oldVersionMarker || "none"} • new{" "}
													{audit.newVersionMarker || "none"}
												</p>
												{audit.oldVersionMarker || audit.revertedToVersionMarker ? (
													<button
														type="button"
														className="inline-button"
														onClick={() => stageAssistantRevert(audit)}
													>
														Stage Revert
													</button>
												) : null}
											</article>
										))}
										{assistantAudits.length === 0 ? (
											<p className="empty-state">Audit rows will appear after approvals.</p>
										) : null}
									</div>
								</section>
							</aside>
						</div>
					</section>
				) : page === "search" ? (
					<section className="workspace-shell">
						<header className="workspace-header">
							<div>
								<p className="workspace-eyebrow">Search</p>
								<h1>Search processed document chunks.</h1>
								<p className="workspace-intro">
									Enter a natural-language query, optionally narrow it to a folder
									prefix, and inspect the nearest matching chunks stored in Postgres.
								</p>
							</div>
							<div className="header-badge-card">
								<p className="meta-label">Retrieval status</p>
								<p className="header-badge-value">
									{searchSubtitle(searchResults.length, searchLoading)}
								</p>
								<p className="header-badge-copy">
									Results come from OpenSearch neural search over processed
									document chunks.
								</p>
							</div>
						</header>

						<div className="search-layout">
							<form className="search-card" onSubmit={handleSearchSubmit}>
								<div className="panel-heading compact">
									<div>
										<h3>Semantic query</h3>
										<p>Use the same embedding model family as ingestion.</p>
									</div>
								</div>

								<label className="field-group">
									<span>Search query</span>
									<textarea
										value={searchQuery}
										onChange={(event) => setSearchQuery(event.target.value)}
										placeholder="How do we refresh kubeconfig for the cluster?"
										rows={4}
									/>
								</label>

								<label className="field-group">
									<span>Optional prefix filter</span>
									<input
										type="text"
										value={searchPrefix}
										onChange={(event) => setSearchPrefix(event.target.value)}
										placeholder="scripts/ or docs/"
									/>
								</label>

								<div className="metadata-filter-grid">
									<label className="field-group">
										<span>Metadata key</span>
										<input
											type="text"
											value={searchMetadataKey}
											onChange={(event) => setSearchMetadataKey(event.target.value)}
											placeholder="tag"
										/>
									</label>
									<label className="field-group">
										<span>Metadata value</span>
										<input
											type="text"
											value={searchMetadataValue}
											onChange={(event) => setSearchMetadataValue(event.target.value)}
											placeholder="runbook"
										/>
									</label>
								</div>

								<div className="search-actions">
									<button
										type="submit"
										className="menu-action primary"
										disabled={searchLoading || contextState.status === "loading"}
									>
										{searchLoading ? "Searching..." : "Search Chunks"}
									</button>
									<button
										type="button"
										className="menu-action"
										onClick={() => void handleContextSubmit()}
										disabled={searchLoading || contextState.status === "loading"}
									>
										{contextState.status === "loading" ? "Assembling..." : "Assemble Context"}
									</button>
									<button
										type="button"
										className="menu-action"
										onClick={() => {
											setSearchQuery("");
											setSearchPrefix("");
											setSearchMetadataKey("");
											setSearchMetadataValue("");
											setSearchResults([]);
											setSearchError("");
											setSubmittedQuery("");
											setContextState({
												status: "idle",
												query: "",
												context: "",
												citations: [],
												hits: [],
												maxChars: 0,
												truncated: false,
												error: "",
											});
											setHistoryState({
												status: "idle",
												documentId: "",
												sourceLabel: "",
												processingVersion: 0,
												events: [],
												error: "",
											});
											setDocumentOperationsState(initialDocumentOperationsState());
										}}
										disabled={searchLoading || contextState.status === "loading"}
									>
										Clear
									</button>
								</div>

								{searchError ? <p className="error-text">{searchError}</p> : null}
							</form>

							<div className="search-results-column">
								<div className="search-results-card">
									<div className="panel-heading compact">
										<div>
											<h3>Results</h3>
											<p>
												{submittedQuery
													? `Ranked matches for "${submittedQuery}".`
													: "Run a query to inspect matching chunks."}
											</p>
										</div>
									</div>

									{!searchLoading && searchResults.length === 0 && !searchError ? (
										<p className="empty-state">
											{submittedQuery
												? "No processed chunks matched this query yet."
												: "Search results will appear here."}
										</p>
									) : null}

									<div className="search-result-list">
										{searchResults.map((result) => (
											<article
												key={`${result.documentId}-${result.chunkId}`}
												className="search-result-card"
											>
												<div className="search-result-header">
													<div>
														<p className="search-result-title">{result.objectKey || result.documentId}</p>
														<p className="search-result-meta">
															{result.contentType || "Unknown type"} • chunk {result.chunkIndex}
														</p>
													</div>
													<div className="search-score-pill">
														{formatSimilarity(result.similarity)}
													</div>
												</div>

												<p className="search-result-text">{result.chunkText}</p>

												<div className="search-result-footer">
													<div className="citation-block">
														<p className="search-result-meta">
															Citation: <span className="citation-code">{citationLabel(result)}</span>
														</p>
														<p className="search-result-meta">
															Document ID: {result.documentId}
															{result.lastProcessedAt
																? ` • Indexed ${formatTimestamp(result.lastProcessedAt)}`
																: ""}
														</p>
													</div>
													<div className="search-result-actions">
														<button
															type="button"
															className="inline-button"
															onClick={() => handleStartDocumentOperations(result)}
															aria-label={`Manage ${result.objectKey || result.documentId}`}
														>
															Manage
														</button>
														<button
															type="button"
															className="inline-button"
															onClick={() => void handleLoadHistory(result)}
															disabled={
																historyState.status === "loading" &&
																historyState.documentId === result.documentId
															}
															aria-label={`History for ${result.objectKey || result.documentId}`}
														>
															History
														</button>
														{result.objectKey ? (
															<a className="inline-button" href={documentOpenUrl(result.objectKey)}>
																Open Source
															</a>
														) : null}
														{result.objectKey ? (
															<a className="inline-button" href={documentDownloadUrl(result.objectKey)}>
																Download
															</a>
														) : null}
													</div>
												</div>
											</article>
										))}
									</div>
								</div>

								<section className="context-card" aria-live="polite">
									<div className="panel-heading compact">
										<div>
											<h3>Context block</h3>
											<p>
												{contextState.query
													? `Cited context for "${contextState.query}".`
													: "Assembled context will appear here."}
											</p>
										</div>
										{contextState.status === "loading" ? (
											<span className="status-pill busy">Assembling</span>
										) : contextState.status === "ready" ? (
											<span className="status-pill">Ready</span>
										) : null}
									</div>

									{contextState.error ? <p className="error-text">{contextState.error}</p> : null}
									{contextState.status === "idle" ? (
										<p className="empty-state">Context output will appear here.</p>
									) : null}
									{contextState.status === "loading" ? (
										<p className="empty-state">Assembling cited context...</p>
									) : null}
									{contextState.status === "ready" && !contextState.context ? (
										<p className="empty-state">No context could be assembled from the current filters.</p>
									) : null}
									{contextState.context ? (
										<pre className="context-output">{contextState.context}</pre>
									) : null}
									{contextState.truncated ? (
										<p className="search-result-meta">
											Truncated at {contextState.maxChars} characters.
										</p>
									) : null}
									{contextState.citations.length > 0 ? (
										<div className="context-citations">
											<p className="meta-label">Citations</p>
											<ol>
												{contextState.citations.map((entry) => (
													<li key={`${entry.reference}-${contextCitationLabel(entry)}`}>
														<span className="citation-code">{entry.reference}</span>
														<span>{contextCitationLabel(entry)}</span>
														{contextCitationMeta(entry) ? (
															<small>{contextCitationMeta(entry)}</small>
														) : null}
													</li>
												))}
											</ol>
										</div>
									) : null}
								</section>

								<section
									className="document-actions-card"
									aria-label="Document actions"
									aria-live="polite"
								>
									<div className="panel-heading compact">
										<div>
											<h3>Document actions</h3>
											<p>
												{documentOperationsState.documentId
													? `${documentOperationsState.sourceLabel} selected for curation, editing, and reprocessing.`
													: "Select a search result to manage its control-plane state."}
											</p>
										</div>
										{documentOperationsState.status === "loading" ? (
											<span className="status-pill busy">Working</span>
										) : documentOperationsState.status === "success" ? (
											<span className="status-pill">Done</span>
										) : null}
									</div>

									{documentOperationsState.documentId ? (
										<div className="document-actions-grid">
											<div className="metadata-preview">
												<p className="meta-label">Current metadata</p>
												{documentOperationMetadataEntries.length > 0 ? (
													<dl>
														{documentOperationMetadataEntries.map(([key, value]) => (
															<div key={key}>
																<dt>{key}</dt>
																<dd>{formatMetadataValue(value)}</dd>
															</div>
														))}
													</dl>
												) : (
													<p className="empty-state">No metadata is recorded for this document.</p>
												)}
											</div>

											<form className="document-actions-form" onSubmit={handleCurationSubmit}>
												<div className="metadata-filter-grid">
													<label className="field-group">
														<span>Document metadata key</span>
														<input
															type="text"
															value={documentOperationsState.metadataKey}
															onChange={(event) =>
																setDocumentOperationsState((current) => ({
																	...current,
																	metadataKey: event.target.value,
																}))
															}
															placeholder="tag"
														/>
													</label>
													<label className="field-group">
														<span>Document metadata value</span>
														<input
															type="text"
															value={documentOperationsState.metadataValue}
															onChange={(event) =>
																setDocumentOperationsState((current) => ({
																	...current,
																	metadataValue: event.target.value,
																}))
															}
															placeholder="runbook"
														/>
													</label>
												</div>

												<label className="checkbox-field">
													<input
														type="checkbox"
														checked={documentOperationsState.replace}
														onChange={(event) =>
															setDocumentOperationsState((current) => ({
																...current,
																replace: event.target.checked,
															}))
														}
													/>
													<span>Replace metadata object</span>
												</label>

												<div className="document-actions-row">
													<button
														type="submit"
														className="menu-action primary"
														disabled={documentOperationsState.status === "loading"}
													>
														Update Metadata
													</button>
													<button
														type="button"
														className="menu-action"
														onClick={() => void handleReprocessSubmit()}
														disabled={documentOperationsState.status === "loading"}
													>
														Queue Reprocess
													</button>
												</div>

												{documentOperationsState.error ? (
													<p className="error-text">{documentOperationsState.error}</p>
												) : null}
												{documentOperationsState.message ? (
													<p className="success-text">{documentOperationsState.message}</p>
												) : null}
											</form>

											<div className="text-edit-panel">
												<div className="panel-heading compact">
													<div>
														<h4>Text edit</h4>
														<p>
															{canEditSelectedDocument
																? "Load the current raw text before overwriting the source object."
																: "Text editing is available for text documents with a source object."}
														</p>
													</div>
													{documentOperationsState.editStatus === "loading" ? (
														<span className="status-pill busy">Loading</span>
													) : documentOperationsState.editStatus === "saving" ? (
														<span className="status-pill busy">Saving</span>
													) : documentOperationsState.editStatus === "ready" ? (
														<span className="status-pill">Loaded</span>
													) : null}
												</div>

												{canEditSelectedDocument ? (
													<>
														<div className="document-actions-row">
															<button
																type="button"
																className="menu-action"
																onClick={() => void handleLoadEditableText()}
																disabled={
																	documentOperationsState.editStatus === "loading" ||
																	documentOperationsState.editStatus === "saving"
																}
															>
																{documentOperationsState.editStatus === "ready"
																	? "Reload Current Text"
																	: "Load Current Text"}
															</button>
														</div>

														{documentOperationsState.editError ? (
															<p className="error-text">{documentOperationsState.editError}</p>
														) : null}
														{documentOperationsState.editMessage ? (
															<p className="success-text">{documentOperationsState.editMessage}</p>
														) : null}

														{documentOperationsState.editStatus === "ready" ||
														documentOperationsState.editStatus === "saving" ? (
															<form className="document-edit-form" onSubmit={handleEditTextSubmit}>
																<label className="field-group">
																	<span>Editable document text</span>
																	<textarea
																		value={documentOperationsState.editText}
																		onChange={(event) =>
																			setDocumentOperationsState((current) => ({
																				...current,
																				editText: event.target.value,
																				editError: "",
																				editMessage: "",
																				editConfirmed: false,
																			}))
																		}
																		rows={12}
																	/>
																</label>

																<label className="checkbox-field">
																	<input
																		type="checkbox"
																		checked={documentOperationsState.editConfirmed}
																		onChange={(event) =>
																			setDocumentOperationsState((current) => ({
																				...current,
																				editConfirmed: event.target.checked,
																				editError: "",
																			}))
																		}
																	/>
																	<span>Confirm raw text overwrite</span>
																</label>

																<div className="document-actions-row">
																	<button
																		type="submit"
																		className="menu-action primary"
																		disabled={documentOperationsState.editStatus === "saving"}
																	>
																		{documentOperationsState.editStatus === "saving"
																			? "Saving Text..."
																			: "Save Text Edit"}
																	</button>
																</div>
															</form>
														) : (
															<p className="empty-state">Load the current text to start a guarded edit.</p>
														)}
													</>
												) : (
													<p className="empty-state">Select a text search result with an object key.</p>
												)}
											</div>
										</div>
									) : (
										<p className="empty-state">Document actions will appear here.</p>
									)}
								</section>

								<LifecycleHistoryPanel
									historyState={historyState}
									idleMessage="Select a search result to inspect durable processing events."
								/>
							</div>
						</div>
					</section>
				) : page === "inventory" ? (
					<section className="workspace-shell">
						<header className="workspace-header">
							<div>
								<p className="workspace-eyebrow">Inventory</p>
								<h1>Inspect document processing state.</h1>
								<p className="workspace-intro">
									List Postgres-backed inventory rows to check reconciliation status,
									processing versions, lifecycle summaries, and curated metadata.
								</p>
							</div>
							<div className="header-badge-card">
								<p className="meta-label">Inventory status</p>
								<p className="header-badge-value">
									{inventorySubtitle(
										inventoryDocuments.length,
										inventoryLoading,
										inventoryLoaded,
									)}
								</p>
								<p className="header-badge-copy">
									Rows come from `rag.documents`, the control-plane inventory table.
								</p>
							</div>
						</header>

						<div className="inventory-layout">
							<form className="inventory-card" onSubmit={handleInventorySubmit}>
								<div className="panel-heading compact">
									<div>
										<h3>Inventory filters</h3>
										<p>Narrow by lifecycle status, object-key prefix, or one metadata field.</p>
									</div>
								</div>

								<label className="field-group">
									<span>Inventory status filter</span>
									<select
										value={inventoryStatusFilter}
										onChange={(event) => setInventoryStatusFilter(event.target.value)}
									>
										<option value="">Any status</option>
										<option value="pending">pending</option>
										<option value="processing">processing</option>
										<option value="processed">processed</option>
										<option value="failed">failed</option>
										<option value="unsupported">unsupported</option>
									</select>
								</label>

								<label className="field-group">
									<span>Inventory document ID filter</span>
									<input
										type="text"
										value={inventoryDocumentIdFilter}
										onChange={(event) => setInventoryDocumentIdFilter(event.target.value)}
										placeholder="s3://documents/runbooks/process.md"
									/>
								</label>

								<label className="field-group">
									<span>Inventory prefix filter</span>
									<input
										type="text"
										value={inventoryPrefixFilter}
										onChange={(event) => setInventoryPrefixFilter(event.target.value)}
										placeholder="runbooks/ or docs/"
									/>
								</label>

								<div className="metadata-filter-grid">
									<label className="field-group">
										<span>Inventory metadata key</span>
										<input
											type="text"
											value={inventoryMetadataKey}
											onChange={(event) => setInventoryMetadataKey(event.target.value)}
											placeholder="tag"
										/>
									</label>
									<label className="field-group">
										<span>Inventory metadata value</span>
										<input
											type="text"
											value={inventoryMetadataValue}
											onChange={(event) => setInventoryMetadataValue(event.target.value)}
											placeholder="runbook"
										/>
									</label>
								</div>

								<div className="search-actions">
									<button
										type="submit"
										className="menu-action primary"
										disabled={inventoryLoading || inventoryScanState.status === "loading"}
									>
										{inventoryLoading ? "Loading..." : "Load Inventory"}
									</button>
									<button
										type="button"
										className="menu-action"
										onClick={() => void handleInventoryScanSubmit()}
										disabled={inventoryLoading || inventoryScanState.status === "loading"}
									>
										{inventoryScanState.status === "loading" ? "Scanning..." : "Scan Bucket"}
									</button>
									<button
										type="button"
										className="menu-action"
										onClick={() => {
											setInventoryStatusFilter("");
											setInventoryDocumentIdFilter("");
											setInventoryPrefixFilter("");
											setInventoryMetadataKey("");
											setInventoryMetadataValue("");
											setInventoryDocuments([]);
											setInventoryLoaded(false);
											setInventoryError("");
											setInventoryActionState(initialInventoryActionState());
											setInventoryCurationState(initialInventoryCurationState());
											setInventoryEditState(initialInventoryEditState());
											setInventoryScanState(initialInventoryScanState());
										}}
										disabled={inventoryLoading || inventoryScanState.status === "loading"}
									>
										Clear
									</button>
								</div>

								{inventoryError ? <p className="error-text">{inventoryError}</p> : null}
								{inventoryScanState.error ? (
									<p className="error-text">{inventoryScanState.error}</p>
								) : null}
								{inventoryScanState.message ? (
									<p className="success-text">{inventoryScanState.message}</p>
								) : null}
							</form>

							<div className="inventory-results-column">
								<section className="inventory-results-card" aria-live="polite">
									<div className="panel-heading compact">
										<div>
											<h3>Inventory rows</h3>
											<p>
												{inventoryLoaded
													? "Current document state from the control-plane table."
													: "Load inventory to inspect known documents."}
											</p>
										</div>
										{inventoryLoading ? (
											<span className="status-pill busy">Loading</span>
										) : inventoryLoaded ? (
											<span className="status-pill">Loaded</span>
										) : null}
									</div>

									{!inventoryLoaded && !inventoryError ? (
										<p className="empty-state">Inventory rows will appear here.</p>
									) : null}
									{inventoryLoaded && inventoryDocuments.length === 0 && !inventoryError ? (
										<p className="empty-state">No inventory rows matched these filters.</p>
									) : null}

									<div className="inventory-list">
										{inventoryDocuments.map((document) => {
											const entries = metadataEntries(document.metadata);
											const canReprocess =
												document.objectKey && isTextContentType(document.contentType);
											const rowActionActive =
												inventoryActionState.documentId === document.documentId;
											return (
												<article key={document.documentId} className="inventory-row">
													<div className="inventory-row-header">
														<div>
															<p className="search-result-title">
																{document.objectKey || document.documentId}
															</p>
															<p className="search-result-meta">
																{document.contentType || "Unknown type"} • {document.documentId}
															</p>
														</div>
														<span className={`status-pill ${statusClass(document.status)}`}>
															{statusLabel(document.status)}
														</span>
													</div>

													<div className="inventory-facts">
														<div>
															<p className="meta-label">Processing version</p>
															<p>
																current v{document.currentProcessingVersion ?? 0} / desired v{document.desiredProcessingVersion ?? 0}
															</p>
														</div>
														<div>
															<p className="meta-label">Last event</p>
															<p>
																{document.lastEventSubject
																	? lifecycleTitle(document.lastEventSubject)
																	: "No event recorded"}
																{document.lastEventAt
																	? ` • ${formatTimestamp(document.lastEventAt)}`
																	: ""}
															</p>
														</div>
														<div>
															<p className="meta-label">Last processed</p>
															<p>{formatTimestamp(document.lastProcessedAt)}</p>
														</div>
														<div>
															<p className="meta-label">Last reconciled</p>
															<p>{formatTimestamp(document.lastReconciledAt)}</p>
														</div>
													</div>

													{document.lastError ? (
														<p className="error-text">Last error: {document.lastError}</p>
													) : null}

													{entries.length > 0 ? (
														<div className="metadata-preview compact">
															<p className="meta-label">Metadata</p>
															<dl>
																{entries.map(([key, value]) => (
																	<div key={key}>
																		<dt>{key}</dt>
																		<dd>{formatMetadataValue(value)}</dd>
																	</div>
																))}
															</dl>
														</div>
													) : null}

													<div className="search-result-actions">
														<button
															type="button"
															className="inline-button"
															onClick={() =>
																void loadDocumentHistory(
																	document.documentId,
																	document.objectKey || document.documentId,
																)
															}
															disabled={
																historyState.status === "loading" &&
																historyState.documentId === document.documentId
															}
															aria-label={`Inventory history for ${document.objectKey || document.documentId}`}
														>
															History
														</button>
														<button
															type="button"
															className="inline-button"
															onClick={() => handleStartInventoryCuration(document)}
															aria-label={`Curate inventory metadata for ${
																document.objectKey || document.documentId
															}`}
														>
															Curate Metadata
														</button>
														<button
															type="button"
															className="inline-button"
															onClick={() => handleStartInventoryEdit(document)}
															disabled={!canReprocess}
															aria-label={`Edit inventory text for ${
																document.objectKey || document.documentId
															}`}
														>
															Edit Text
														</button>
														<button
															type="button"
															className="inline-button"
															onClick={() => void handleInventoryReprocess(document)}
															disabled={
																!canReprocess ||
																inventoryActionState.status === "loading"
															}
															aria-label={`Queue reprocess for inventory ${
																document.objectKey || document.documentId
															}`}
														>
															Queue Reprocess
														</button>
														{document.objectKey ? (
															<>
																<a className="inline-button" href={documentOpenUrl(document.objectKey)}>
																	Open Source
																</a>
																<a className="inline-button" href={documentDownloadUrl(document.objectKey)}>
																	Download
																</a>
															</>
														) : null}
													</div>
													{rowActionActive && inventoryActionState.error ? (
														<p className="error-text">{inventoryActionState.error}</p>
													) : null}
													{rowActionActive && inventoryActionState.message ? (
														<p className="success-text">{inventoryActionState.message}</p>
													) : null}
												</article>
											);
										})}
									</div>
								</section>

								<section
									className="document-actions-card"
									aria-label="Inventory metadata curation"
									aria-live="polite"
								>
									<div className="panel-heading compact">
										<div>
											<h3>Inventory metadata</h3>
											<p>
												{inventoryCurationState.documentId
													? `${inventoryCurationState.sourceLabel} selected for metadata curation.`
													: "Select an inventory row to curate its metadata."}
											</p>
										</div>
										{inventoryCurationState.status === "loading" ? (
											<span className="status-pill busy">Working</span>
										) : inventoryCurationState.status === "success" ? (
											<span className="status-pill">Done</span>
										) : null}
									</div>

									{inventoryCurationState.documentId ? (
										<div className="document-actions-grid">
											<div className="metadata-preview">
												<p className="meta-label">Current metadata</p>
												{inventoryCurationMetadataEntries.length > 0 ? (
													<dl>
														{inventoryCurationMetadataEntries.map(([key, value]) => (
															<div key={key}>
																<dt>{key}</dt>
																<dd>{formatMetadataValue(value)}</dd>
															</div>
														))}
													</dl>
												) : (
													<p className="empty-state">No metadata is recorded for this document.</p>
												)}
											</div>

											<form
												className="document-actions-form"
												onSubmit={handleInventoryCurationSubmit}
											>
												<div className="metadata-filter-grid">
													<label className="field-group">
														<span>Inventory curation metadata key</span>
														<input
															type="text"
															value={inventoryCurationState.metadataKey}
															onChange={(event) =>
																setInventoryCurationState((current) => ({
																	...current,
																	metadataKey: event.target.value,
																}))
															}
															placeholder="tag"
														/>
													</label>
													<label className="field-group">
														<span>Inventory curation metadata value</span>
														<input
															type="text"
															value={inventoryCurationState.metadataValue}
															onChange={(event) =>
																setInventoryCurationState((current) => ({
																	...current,
																	metadataValue: event.target.value,
																}))
															}
															placeholder="runbook"
														/>
													</label>
												</div>

												<label className="checkbox-field">
													<input
														type="checkbox"
														checked={inventoryCurationState.replace}
														onChange={(event) =>
															setInventoryCurationState((current) => ({
																...current,
																replace: event.target.checked,
															}))
														}
													/>
													<span>Replace inventory metadata object</span>
												</label>

												<div className="document-actions-row">
													<button
														type="submit"
														className="menu-action primary"
														disabled={inventoryCurationState.status === "loading"}
													>
														Update Inventory Metadata
													</button>
												</div>

												{inventoryCurationState.error ? (
													<p className="error-text">{inventoryCurationState.error}</p>
												) : null}
												{inventoryCurationState.message ? (
													<p className="success-text">{inventoryCurationState.message}</p>
												) : null}
											</form>
										</div>
									) : (
										<p className="empty-state">Metadata curation controls will appear here.</p>
									)}
								</section>

								<section
									className="document-actions-card"
									aria-label="Inventory text edit"
									aria-live="polite"
								>
									<div className="panel-heading compact">
										<div>
											<h3>Inventory text edit</h3>
											<p>
												{inventoryEditState.documentId
													? `${inventoryEditState.sourceLabel} selected for guarded text editing.`
													: "Select a text inventory row to edit its raw source object."}
											</p>
										</div>
										{inventoryEditState.status === "loading" ? (
											<span className="status-pill busy">Loading</span>
										) : inventoryEditState.status === "saving" ? (
											<span className="status-pill busy">Saving</span>
										) : inventoryEditState.status === "ready" ? (
											<span className="status-pill">Loaded</span>
										) : null}
									</div>

									{inventoryEditState.documentId ? (
										canEditInventoryDocument ? (
											<div className="text-edit-panel">
												<div className="document-actions-row">
													<button
														type="button"
														className="menu-action"
														onClick={() => void handleLoadInventoryEditableText()}
														disabled={
															inventoryEditState.status === "loading" ||
															inventoryEditState.status === "saving"
														}
													>
														{inventoryEditState.status === "ready"
															? "Reload Inventory Text"
															: "Load Inventory Text"}
													</button>
												</div>

												{inventoryEditState.error ? (
													<p className="error-text">{inventoryEditState.error}</p>
												) : null}
												{inventoryEditState.message ? (
													<p className="success-text">{inventoryEditState.message}</p>
												) : null}

												{inventoryEditState.status === "ready" ||
												inventoryEditState.status === "saving" ? (
													<form
														className="document-edit-form"
														onSubmit={handleInventoryEditTextSubmit}
													>
														<label className="field-group">
															<span>Inventory editable document text</span>
															<textarea
																value={inventoryEditState.text}
																onChange={(event) =>
																	setInventoryEditState((current) => ({
																		...current,
																		text: event.target.value,
																		error: "",
																		message: "",
																		confirmed: false,
																	}))
																}
																rows={12}
															/>
														</label>

														<label className="checkbox-field">
															<input
																type="checkbox"
																checked={inventoryEditState.confirmed}
																onChange={(event) =>
																	setInventoryEditState((current) => ({
																		...current,
																		confirmed: event.target.checked,
																		error: "",
																	}))
																}
															/>
															<span>Confirm inventory raw text overwrite</span>
														</label>

														<div className="document-actions-row">
															<button
																type="submit"
																className="menu-action primary"
																disabled={inventoryEditState.status === "saving"}
															>
																{inventoryEditState.status === "saving"
																	? "Saving Inventory Text..."
																	: "Save Inventory Text Edit"}
															</button>
														</div>
													</form>
												) : (
													<p className="empty-state">Load the current text to start a guarded edit.</p>
												)}
											</div>
										) : (
											<p className="empty-state">Text editing is available for text inventory rows with source object keys.</p>
										)
									) : (
										<p className="empty-state">Text editing controls will appear here.</p>
									)}
								</section>

								<LifecycleHistoryPanel
									historyState={historyState}
									idleMessage="Select an inventory row to inspect durable processing events."
								/>
							</div>
						</div>
					</section>
				) : (
					<section className="workspace-shell">
						<header className="workspace-header">
							<div>
								<p className="workspace-eyebrow">Documents</p>
								<h1>Browse the documents bucket.</h1>
								<p className="workspace-intro">
									Navigate folders, upload new documents, preview inline-supported
									types, and download originals from the same authenticated surface.
								</p>
							</div>
							<div className="header-badge-card">
								<p className="meta-label">Documents access</p>
								<p className="header-badge-value">
									{documentsLoading ? "Loading" : "Ready"}
								</p>
								<p className="header-badge-copy">
									Authenticated users can browse the private MinIO-backed storage
									surface.
								</p>
							</div>
						</header>

						<div className="breadcrumbs" aria-label="Document path breadcrumbs">
							{documentsTree.breadcrumbs.map((crumb) => (
								<button
									key={`${crumb.name}-${crumb.prefix}`}
									type="button"
									className={`breadcrumb ${crumb.prefix === currentPrefix ? "active" : ""}`}
									onClick={() => handleOpenFolder(crumb.prefix)}
								>
									{crumb.name}
								</button>
							))}
						</div>

						<div className="documents-layout">
							<div className="documents-column">
								<form className="upload-card" onSubmit={handleUploadSubmit}>
									<div>
										<h3>Upload</h3>
										<p>Upload into {currentPrefix || "the root documents folder"}.</p>
									</div>
									<input
										type="file"
										onChange={(event) => setUploadFile(event.target.files?.[0] ?? null)}
									/>
									<input
										type="text"
										value={uploadName}
										onChange={(event) => setUploadName(event.target.value)}
										placeholder="Optional file name override"
									/>
									<button type="submit" className="menu-action primary" disabled={uploading}>
										{uploading ? "Uploading..." : "Upload Document"}
									</button>
									{uploadMessage ? <p className="success-text">{uploadMessage}</p> : null}
									{uploadError ? <p className="error-text">{uploadError}</p> : null}
								</form>

								<div className="browser-card">
									<div className="panel-heading compact">
										<div>
											<h3>Folder contents</h3>
											<p>Immediate folders and files at the current prefix.</p>
										</div>
										<button
											type="button"
											className="inline-button"
											onClick={() => void loadDocuments(currentPrefix)}
										>
											Refresh
										</button>
									</div>
									{documentsError ? <p className="error-text">{documentsError}</p> : null}
									{documentsTree.entries.length === 0 && !documentsLoading ? (
										<p className="empty-state">No folders or files are present here yet.</p>
									) : null}
									<div className="document-list" role="list">
										{documentsTree.entries.map((entry) => (
											<button
												key={entry.prefix || entry.objectKey}
												type="button"
												role="listitem"
												className={`document-row ${selectedDocument?.objectKey === entry.objectKey ? "active" : ""}`}
												onClick={() =>
													entry.type === "folder"
														? handleOpenFolder(entry.prefix)
														: void handleSelectDocument(entry)
												}
											>
												<div>
													<p className="document-name">
														{entry.type === "folder" ? "Folder" : "File"}: {entry.name}
													</p>
													<p className="document-meta">
														{entry.type === "folder"
															? entry.prefix
															: `${entry.contentType || "Unknown type"} • ${formatBytes(entry.sizeBytes)}`}
													</p>
												</div>
												{entry.type === "file" && entry.lastModified ? (
													<span className="document-time">
														{formatTimestamp(entry.lastModified)}
													</span>
												) : (
													<span className="document-time">
														{entry.type === "folder" ? "Open" : "Preview"}
													</span>
												)}
											</button>
										))}
									</div>
								</div>
							</div>

							<div className="preview-card">
								<div className="panel-heading compact">
									<div>
										<h3>Preview</h3>
										<p>{fileDescription(selectedDocument)}</p>
									</div>
									{selectedDocument?.objectKey ? (
										<a className="inline-button" href={documentDownloadUrl(selectedDocument.objectKey)}>
											Download
										</a>
									) : null}
								</div>

								{preview.status === "loading" ? <p className="empty-state">Loading preview…</p> : null}
								{preview.status === "error" ? <p className="error-text">{preview.text}</p> : null}
								{preview.kind === "empty" ? (
									<p className="empty-state">Choose a file from the browser to inspect it here.</p>
								) : null}
								{preview.kind === "text" ? <pre className="preview-text">{preview.text}</pre> : null}
								{preview.kind === "image" ? (
									<img
										className="preview-image"
										src={preview.url}
										alt={selectedDocument?.name ?? "Selected document"}
									/>
								) : null}
								{preview.kind === "pdf" ? (
									<iframe
										className="preview-frame"
										src={preview.url}
										title={selectedDocument?.name ?? "Document preview"}
									/>
								) : null}
								{preview.kind === "binary" ? (
									<div className="binary-preview">
										<p>This file type does not render inline yet.</p>
										<p>Use the download link to inspect the original document locally.</p>
									</div>
								) : null}
							</div>
						</div>
					</section>
				)}
			</div>

			<footer className="legal-footer" ref={footerRef}>
				<a href="/privacy-policy.html">Privacy Policy</a>
				<a href="/terms-of-service.html">Terms of Service</a>
			</footer>
		</main>
	);
}

export default App;
