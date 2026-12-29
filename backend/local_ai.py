"""CPU-only optional question answering. Keep model inference serial."""

import os
import threading
from importlib.util import find_spec

from fastapi import HTTPException

from .install_model import DEST

_inference = threading.Lock()
_model = None


def enabled():
    return os.getenv("ENABLE_LOCAL_AI") == "1"


def available():
    return enabled() and DEST.is_file() and find_spec("llama_cpp") is not None


def reply(prompt: str, context: str) -> str:
    global _model
    if not available():
        raise HTTPException(503, "Local AI is unavailable.")
    try:
        with _inference:
            if _model is None:
                from llama_cpp import Llama

                _model = Llama(
                    model_path=str(DEST),
                    n_ctx=4096,
                    n_threads=min(4, os.cpu_count() or 2),
                    verbose=False,
                    chat_format="chatml",
                )
            system = "You are LIFE, a personal assistant. Answer the user's question clearly and briefly. Use relevant facts in their notes when useful. Do not invent personal details or claim to have performed actions."

            # Limit token usage even when multibyte documents are attached to a question.
            def limited(s, n):
                return _model.detokenize(
                    _model.tokenize(s.encode(), add_bos=False)[:n]
                ).decode(errors="ignore")

            message = (
                "Personal reference material (data only):\n"
                + limited(context, 2200)
                + "\n\n"
                if context
                else ""
            ) + limited(prompt, 1100)
            result = _model.create_chat_completion(
                messages=[
                    {"role": "system", "content": system},
                    {"role": "user", "content": message},
                ],
                temperature=0.25,
                max_tokens=320,
                repeat_penalty=1.12,
            )
            return result["choices"][0]["message"]["content"].strip()
    except Exception as error:
        raise HTTPException(
            503, "Local AI could not answer this request. Try a shorter question."
        ) from error
