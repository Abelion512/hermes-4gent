"""Byte-cap classification and response-size masking in agent/error_classifier.

Two behaviours that live in the same file and must both hold:
- the fork's request-body byte caps (Novita / Z.AI wordings reported as a 400)
- upstream's provider_error_resets refactor, whose _RESPONSE_SIZE masks response
  size wording but leaves tool/function history and shared limits alone.
"""

from agent.error_classifier import _RESPONSE_SIZE, _is_byte_size_limit_message


def test_zai_request_size_limit_is_a_byte_cap():
    assert _is_byte_size_limit_message("Request size exceeds the limit of 200000")


def test_novita_request_body_too_large_is_a_byte_cap():
    assert _is_byte_size_limit_message("request body too large, must be less than 20MB")


def test_novita_request_size_bytes_wording_is_not_this_helper():
    # The fork's path for "RequestSize(bytes): ... Limit(bytes): ..." is the 413 /
    # byte-quantity rule, not this helper. False here is the expected value and
    # matches origin/main.
    assert not _is_byte_size_limit_message(
        "RequestSize(bytes): 34021227, Limit(bytes): 33554432")


def test_field_length_complaint_is_not_a_byte_cap():
    assert not _is_byte_size_limit_message(
        "tools[0].description content length exceeds maximum allowed")


def test_token_cap_is_not_a_byte_cap():
    assert not _is_byte_size_limit_message("too many tokens, prompt is too long")


def test_response_size_wording_is_masked():
    assert _RESPONSE_SIZE.search("response size too large")


def test_tool_history_size_wording_is_kept():
    assert not _RESPONSE_SIZE.search("tool response size too large")


def test_shared_request_response_limit_is_kept():
    assert not _RESPONSE_SIZE.search("request and response size too large")
