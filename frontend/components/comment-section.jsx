"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { LoaderCircle, MessageCircle, Pencil, Reply, ThumbsDown, ThumbsUp, Trash2, Languages, Flag } from "lucide-react";
import { Button } from "@/components/ui/button";

const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";
const languages = [
  { code: "en", name: "English" },
  { code: "hi", name: "Hindi" },
  { code: "bn", name: "Bengali" },
  { code: "ta", name: "Tamil" },
  { code: "es", name: "Spanish" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
];
const reportReasons = ["spam", "harassment", "offensive", "misinformation", "other"];
const editWindowMs = 15 * 60 * 1000;

function getToken() {
  return typeof window === "undefined" ? "" : localStorage.getItem("token") || "";
}

function formatDate(date) {
  return new Date(date).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

function renderTextWithMentions(text) {
  return String(text).split(/(@[\p{L}\p{N}_.-]+)/gu).map((part, index) => (
    part.startsWith("@")
      ? <span key={`${part}-${index}`} className="font-medium text-blue-700 dark:text-blue-300">{part}</span>
      : part
  ));
}

function getErrorMessage(data, fallback) {
  return data?.message || fallback;
}

export default function CommentSection({ videoId }) {
  const [comments, setComments] = useState([]);
  const [user, setUser] = useState(null);
  const [sort, setSort] = useState("newest");
  const [preferredLanguage, setPreferredLanguage] = useState("en");
  const [commentLanguage, setCommentLanguage] = useState("en");
  const [text, setText] = useState("");
  const [replyText, setReplyText] = useState("");
  const [replyTarget, setReplyTarget] = useState("");
  const [editTarget, setEditTarget] = useState("");
  const [editText, setEditText] = useState("");
  const [reportTarget, setReportTarget] = useState("");
  const [reportReason, setReportReason] = useState("spam");
  const [reportDetails, setReportDetails] = useState("");
  const [captcha, setCaptcha] = useState(null);
  const [captchaAnswer, setCaptchaAnswer] = useState("");
  const [translations, setTranslations] = useState({});
  const [histories, setHistories] = useState({});
  const [reports, setReports] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busyCommentId, setBusyCommentId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadComments = useCallback(async () => {
    try {
      const response = await fetch(`${apiUrl}/comments/video/${encodeURIComponent(videoId)}?sort=${sort}`);
      const data = await response.json();
      if (!response.ok) throw new Error(getErrorMessage(data, "Could not load comments."));
      setComments(data.comments || []);
      setError("");
    } catch (loadError) {
      setError(loadError.message || "Could not load comments. Check that the backend is running.");
    } finally {
      setIsLoading(false);
    }
  }, [sort, videoId]);

  useEffect(() => {
    queueMicrotask(loadComments);
  }, [loadComments]);

  useEffect(() => {
    const token = getToken();
    if (!token) return;

    async function loadUser() {
      try {
        const response = await fetch(`${apiUrl}/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
        if (!response.ok) return;
        const currentUser = await response.json();
        setUser(currentUser);
        setPreferredLanguage(currentUser.preferredLanguage || "en");
        if (currentUser.isAdmin) loadModeratorReports(token);
      } catch {
        // Comments can still be read if account details are unavailable.
      }
    }

    loadUser();
  }, []);

  async function loadModeratorReports(token = getToken()) {
    if (!token) return;
    try {
      const response = await fetch(`${apiUrl}/comments/reports`, { headers: { Authorization: `Bearer ${token}` } });
      if (response.ok) {
        const data = await response.json();
        setReports(data.reports || []);
      }
    } catch {
      // The report list is only available to moderators.
    }
  }

  async function handleSetPreferredLanguage(language) {
    setPreferredLanguage(language);
    const token = getToken();
    if (!token) return;
    try {
      const response = await fetch(`${apiUrl}/auth/language`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ language }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(getErrorMessage(data, "Could not save language preference."));
      setMessage("Language preference saved.");
      setError("");
    } catch (languageError) {
      setError(languageError.message || "Could not save language preference.");
    }
  }

  async function handleCreateComment(event, parentCommentId = null) {
    event.preventDefault();
    const commentText = parentCommentId ? replyText : text;
    if (!getToken()) {
      setError("Sign in to post a comment.");
      return;
    }
    if (!commentText.trim()) {
      setError("Write a comment first.");
      return;
    }

    setIsSubmitting(true);
    setError("");
    setMessage("");
    try {
      const token = getToken();
      const response = await fetch(`${apiUrl}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          videoId,
          text: commentText,
          language: commentLanguage,
          parentCommentId,
          ...(captcha ? { captchaId: captcha.id, captchaAnswer } : {}),
        }),
      });
      const data = await response.json();
      if (response.status === 428 && data.captcha) {
        setCaptcha(data.captcha);
        setCaptchaAnswer("");
        setError(data.message || "Solve the quick check to continue.");
        return;
      }
      if (!response.ok) throw new Error(getErrorMessage(data, "Could not post the comment."));

      setText("");
      setReplyText("");
      setReplyTarget("");
      setCaptcha(null);
      setCaptchaAnswer("");
      setMessage("Comment posted.");
      await loadComments();
    } catch (submitError) {
      setError(submitError.message || "Could not post the comment.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleReaction(commentId, reaction) {
    const token = getToken();
    if (!token) {
      setError("Sign in to react to comments.");
      return;
    }
    setBusyCommentId(commentId);
    setError("");
    try {
      const response = await fetch(`${apiUrl}/comments/${commentId}/reaction`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ reaction }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(getErrorMessage(data, "Could not save reaction."));
      await loadComments();
    } catch (reactionError) {
      setError(reactionError.message || "Could not save reaction.");
    } finally {
      setBusyCommentId("");
    }
  }

  async function handleEdit(comment) {
    setBusyCommentId(comment._id);
    setError("");
    try {
      const token = getToken();
      const response = await fetch(`${apiUrl}/comments/${comment._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ text: editText, expectedUpdatedAt: comment.updatedAt }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(getErrorMessage(data, "Could not edit the comment."));
      setEditTarget("");
      setEditText("");
      setMessage("Comment updated.");
      await loadComments();
    } catch (editError) {
      setError(editError.message || "Could not edit the comment.");
    } finally {
      setBusyCommentId("");
    }
  }

  async function handleDelete(commentId) {
    if (!window.confirm("Delete this comment? Replies will stay visible.")) return;
    setBusyCommentId(commentId);
    setError("");
    try {
      const response = await fetch(`${apiUrl}/comments/${commentId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      const data = await response.json();
      if (!response.ok) throw new Error(getErrorMessage(data, "Could not delete the comment."));
      setMessage("Comment deleted.");
      await loadComments();
    } catch (deleteError) {
      setError(deleteError.message || "Could not delete the comment.");
    } finally {
      setBusyCommentId("");
    }
  }

  async function handleTranslate(commentId) {
    setBusyCommentId(commentId);
    setError("");
    try {
      const response = await fetch(`${apiUrl}/comments/${commentId}/translate`, {
        method: "POST",
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      const data = await response.json();
      if (!response.ok) throw new Error(getErrorMessage(data, "Could not translate this comment."));
      setTranslations((current) => ({ ...current, [commentId]: data.text }));
    } catch (translateError) {
      setError(translateError.message || "Could not translate this comment.");
    } finally {
      setBusyCommentId("");
    }
  }

  async function handleReport(event, commentId) {
    event.preventDefault();
    setBusyCommentId(commentId);
    setError("");
    try {
      const response = await fetch(`${apiUrl}/comments/${commentId}/report`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify({ reason: reportReason, details: reportDetails }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(getErrorMessage(data, "Could not report this comment."));
      setReportTarget("");
      setReportDetails("");
      setMessage("Report sent for moderator review.");
    } catch (reportError) {
      setError(reportError.message || "Could not report this comment.");
    } finally {
      setBusyCommentId("");
    }
  }

  async function handleHistory(commentId) {
    if (histories[commentId]) {
      setHistories((current) => ({ ...current, [commentId]: null }));
      return;
    }
    try {
      const response = await fetch(`${apiUrl}/comments/${commentId}/history`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      const data = await response.json();
      if (!response.ok) throw new Error(getErrorMessage(data, "Could not load comment history."));
      setHistories((current) => ({ ...current, [commentId]: data.history || [] }));
    } catch (historyError) {
      setError(historyError.message || "Could not load comment history.");
    }
  }

  async function handleModeration(commentId, moderationStatus) {
    try {
      const response = await fetch(`${apiUrl}/comments/${commentId}/moderation`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify({ moderationStatus, reportStatus: moderationStatus === "hidden" ? "actioned" : "dismissed" }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(getErrorMessage(data, "Could not update moderation status."));
      setMessage("Moderation decision saved.");
      await Promise.all([loadComments(), loadModeratorReports()]);
    } catch (moderationError) {
      setError(moderationError.message || "Could not update moderation status.");
    }
  }

  function renderComment(comment, depth = 0) {
    const authorId = String(comment.authorId?._id || comment.authorId || "");
    const isOwnComment = user && authorId === String(user._id || user.id);
    const canEdit = isOwnComment && !comment.isDeleted && Date.now() - new Date(comment.createdAt).getTime() <= editWindowMs;
    const children = comments.filter((item) => String(item.parentCommentId || "") === String(comment._id));
    const avatarStyle = comment.authorProfilePicture ? { backgroundImage: `url("${comment.authorProfilePicture}")` } : undefined;
    const avatarLabel = (comment.authorName || "U").trim().charAt(0).toUpperCase();

    return (
      <article key={comment._id} className={`border-t border-slate-200 py-5 dark:border-slate-800 ${depth ? "ml-5 border-l pl-4 sm:ml-8" : ""}`}>
        <div className="flex gap-3">
          <div
            role={comment.authorProfilePicture ? "img" : undefined}
            aria-label={comment.authorProfilePicture ? `${comment.authorName} profile picture` : undefined}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-200 bg-cover bg-center text-sm font-semibold text-slate-700 dark:bg-slate-700 dark:text-slate-100"
            style={avatarStyle}
          >
            {!comment.authorProfilePicture && avatarLabel}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-semibold text-slate-900 dark:text-white">{comment.authorName || "User"}</span>
              {comment.location && <span>{comment.location}</span>}
              <time dateTime={comment.createdAt}>{formatDate(comment.createdAt)}</time>
              {comment.isEdited && <span>Edited</span>}
            </div>

            {editTarget === comment._id ? (
              <div className="mt-3 space-y-2">
                <textarea value={editText} onChange={(event) => setEditText(event.target.value)} maxLength={2000} rows={3} aria-label="Edit comment" className="w-full rounded-md border border-slate-300 bg-white p-3 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
                <div className="flex gap-2">
                  <Button size="sm" disabled={busyCommentId === comment._id} onClick={() => handleEdit(comment)}>Save edit</Button>
                  <Button size="sm" variant="outline" onClick={() => setEditTarget("")}>Cancel</Button>
                </div>
              </div>
            ) : (
              <p className={`mt-2 whitespace-pre-wrap break-words text-sm leading-6 ${comment.isDeleted ? "italic text-slate-500" : "text-slate-800 dark:text-slate-200"}`}>
                {renderTextWithMentions(comment.text)}
              </p>
            )}
            {translations[comment._id] && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600 dark:text-slate-300">{translations[comment._id]}</p>}

            <div className="mt-3 flex flex-wrap items-center gap-1">
              <Button size="sm" variant="ghost" disabled={busyCommentId === comment._id || comment.isDeleted} onClick={() => handleReaction(comment._id, "like")} aria-label="Like comment">
                <ThumbsUp size={15} /> {comment.likes?.length || 0}
              </Button>
              <Button size="sm" variant="ghost" disabled={busyCommentId === comment._id || comment.isDeleted} onClick={() => handleReaction(comment._id, "dislike")} aria-label="Dislike comment">
                <ThumbsDown size={15} /> {comment.dislikes?.length || 0}
              </Button>
              {!comment.isDeleted && <Button size="sm" variant="ghost" onClick={() => { setReplyTarget(replyTarget === comment._id ? "" : comment._id); setReplyText(""); }}><Reply size={15} /> Reply</Button>}
              {user && !comment.isDeleted && <Button size="sm" variant="ghost" disabled={busyCommentId === comment._id} onClick={() => handleTranslate(comment._id)}><Languages size={15} /> Translate</Button>}
              {isOwnComment && <Button size="sm" variant="ghost" disabled={!canEdit || busyCommentId === comment._id} title={canEdit ? "Edit comment" : "The 15 minute edit window has passed"} onClick={() => { setEditTarget(comment._id); setEditText(comment.text); }}><Pencil size={15} /> Edit</Button>}
              {isOwnComment && <Button size="sm" variant="ghost" disabled={!canEdit || busyCommentId === comment._id} title={canEdit ? "Delete comment" : "The 15 minute delete window has passed"} onClick={() => handleDelete(comment._id)}><Trash2 size={15} /> Delete</Button>}
              {user && !isOwnComment && !comment.isDeleted && <Button size="sm" variant="ghost" onClick={() => setReportTarget(reportTarget === comment._id ? "" : comment._id)}><Flag size={15} /> Report</Button>}
              {isOwnComment && <Button size="sm" variant="ghost" onClick={() => handleHistory(comment._id)}>History</Button>}
            </div>

            {replyTarget === comment._id && (
              <form className="mt-3 space-y-2" onSubmit={(event) => handleCreateComment(event, comment._id)}>
                <label htmlFor={`reply-${comment._id}`} className="sr-only">Write a reply</label>
                <textarea id={`reply-${comment._id}`} value={replyText} onChange={(event) => setReplyText(event.target.value)} maxLength={2000} rows={2} placeholder="Write a reply. Use @username to mention someone." className="w-full rounded-md border border-slate-300 bg-white p-3 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
                <div className="flex gap-2">
                  <Button size="sm" disabled={isSubmitting}>{isSubmitting ? "Posting..." : "Reply"}</Button>
                  <Button size="sm" type="button" variant="outline" onClick={() => setReplyTarget("")}>Cancel</Button>
                </div>
              </form>
            )}

            {reportTarget === comment._id && (
              <form className="mt-3 space-y-2 rounded-md bg-slate-50 p-3 dark:bg-slate-900" onSubmit={(event) => handleReport(event, comment._id)}>
                <label htmlFor={`report-reason-${comment._id}`} className="block text-xs font-medium">Report reason</label>
                <select id={`report-reason-${comment._id}`} value={reportReason} onChange={(event) => setReportReason(event.target.value)} className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950">
                  {reportReasons.map((reason) => <option key={reason} value={reason}>{reason[0].toUpperCase() + reason.slice(1)}</option>)}
                </select>
                <label htmlFor={`report-details-${comment._id}`} className="sr-only">Optional report details</label>
                <textarea id={`report-details-${comment._id}`} value={reportDetails} onChange={(event) => setReportDetails(event.target.value)} maxLength={500} rows={2} placeholder="Optional details" className="w-full rounded-md border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
                <div className="flex gap-2">
                  <Button size="sm" disabled={busyCommentId === comment._id}>{busyCommentId === comment._id ? "Sending..." : "Send report"}</Button>
                  <Button size="sm" type="button" variant="outline" onClick={() => setReportTarget("")}>Cancel</Button>
                </div>
              </form>
            )}

            {histories[comment._id] && (
              <ol className="mt-3 space-y-2 rounded-md bg-slate-50 p-3 text-xs dark:bg-slate-900">
                {histories[comment._id].map((item) => (
                  <li key={item._id}>
                    <span className="font-medium">{item.action}</span> · {formatDate(item.createdAt)}
                    {item.oldText && <p className="mt-1 text-slate-500">Previous: {item.oldText}</p>}
                    {item.newText && <p className="mt-1 text-slate-500">Updated: {item.newText}</p>}
                  </li>
                ))}
              </ol>
            )}

            {children.map((child) => renderComment(child, Math.min(depth + 1, 3)))}
          </div>
        </div>
      </article>
    );
  }

  const rootComments = comments.filter((comment) => !comment.parentCommentId || !comments.some((candidate) => String(candidate._id) === String(comment.parentCommentId)));

  return (
    <section className="mt-8 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-6" aria-labelledby="comments-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="comments-heading" className="flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-white">
          <MessageCircle size={19} /> Comments <span className="text-sm font-normal text-slate-500">{comments.length}</span>
        </h2>
        <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
          Sort
          <select value={sort} onChange={(event) => { setIsLoading(true); setSort(event.target.value); }} className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white">
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
            <option value="liked">Most liked</option>
            <option value="relevant">Most relevant</option>
          </select>
        </label>
      </div>

      {error && <p role="alert" className="mt-4 rounded-md bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
      {message && <p role="status" className="mt-4 rounded-md bg-green-50 p-3 text-sm text-green-700 dark:bg-green-950/40 dark:text-green-300">{message}</p>}

      <div className="mt-5 flex flex-wrap items-center gap-2 text-sm">
        <label htmlFor="preferred-language" className="text-slate-600 dark:text-slate-300">Translate comments to</label>
        <select id="preferred-language" value={preferredLanguage} onChange={(event) => handleSetPreferredLanguage(event.target.value)} disabled={!user} className="rounded-md border border-slate-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950 dark:text-white">
          {languages.map((language) => <option key={language.code} value={language.code}>{language.name}</option>)}
        </select>
        {!user && <Link href="/login" className="text-blue-700 underline dark:text-blue-300">Sign in to save your preference</Link>}
      </div>

      <form className="mt-5 space-y-3" onSubmit={(event) => handleCreateComment(event)}>
        {user ? (
          <>
            <label htmlFor="comment-text" className="sr-only">Write a comment</label>
            <textarea id="comment-text" value={text} onChange={(event) => setText(event.target.value)} maxLength={2000} rows={3} placeholder="Write a comment. Use @username to mention someone." className="w-full rounded-md border border-slate-300 bg-white p-3 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                Comment language
                <select value={commentLanguage} onChange={(event) => setCommentLanguage(event.target.value)} className="rounded-md border border-slate-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950 dark:text-white">
                  {languages.map((language) => <option key={language.code} value={language.code}>{language.name}</option>)}
                </select>
              </label>
              <span className="text-xs text-slate-500">{text.length}/2000</span>
            </div>
            {captcha && (
              <div className="flex flex-wrap items-end gap-3 rounded-md bg-amber-50 p-3 dark:bg-amber-950/30">
                <div>
                  <label htmlFor="comment-captcha" className="block text-xs font-medium text-slate-700 dark:text-slate-200">Quick check: {captcha.question}</label>
                  <input id="comment-captcha" value={captchaAnswer} onChange={(event) => setCaptchaAnswer(event.target.value)} inputMode="numeric" required className="mt-1 w-28 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
                </div>
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500">Be kind. Links and spam may be blocked.</span>
              <Button disabled={isSubmitting}>{isSubmitting ? <><LoaderCircle className="animate-spin" size={15} /> Posting...</> : "Comment"}</Button>
            </div>
          </>
        ) : (
          <p className="rounded-md bg-slate-50 p-4 text-sm text-slate-600 dark:bg-slate-950 dark:text-slate-300">
            <Link href="/login" className="font-medium text-blue-700 underline dark:text-blue-300">Sign in</Link> to join the conversation.
          </p>
        )}
      </form>

      {user?.isAdmin && reports.length > 0 && (
        <section className="mt-6 rounded-lg border border-amber-300 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950/20" aria-label="Pending comment reports">
          <h3 className="font-semibold text-slate-900 dark:text-white">Reports for review ({reports.length})</h3>
          <div className="mt-3 space-y-3">
            {reports.map((report) => (
              <div key={report._id} className="rounded-md bg-white p-3 text-sm dark:bg-slate-900">
                <p><strong>{report.reason}</strong>: {report.commentId?.text || "Comment unavailable"}</p>
                {report.details && <p className="mt-1 text-slate-500">{report.details}</p>}
                <div className="mt-2 flex gap-2">
                  <Button size="sm" variant="destructive" onClick={() => handleModeration(report.commentId?._id, "hidden")}>Hide comment</Button>
                  <Button size="sm" variant="outline" onClick={() => handleModeration(report.commentId?._id, "visible")}>Keep visible</Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="mt-4">
        {isLoading ? (
          <div className="flex justify-center py-8"><LoaderCircle className="h-5 w-5 animate-spin text-slate-500" aria-label="Loading comments" /></div>
        ) : rootComments.length ? (
          rootComments.map((comment) => renderComment(comment))
        ) : (
          <p className="border-t border-slate-200 py-8 text-center text-sm text-slate-500 dark:border-slate-800">No comments yet. Start the conversation.</p>
        )}
      </div>
    </section>
  );
}
