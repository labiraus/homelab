#!/usr/bin/env python3
import contextlib
import importlib.util
import io
import pathlib
import ssl
import tempfile
import unittest
from http.client import IncompleteRead
from unittest.mock import Mock, call, patch
from urllib.error import HTTPError, URLError

import yaml

import fetch_schemas


class SchemaDownloadTests(unittest.TestCase):
    url = "https://example.test/schema.yaml"

    def unavailable(self):
        return HTTPError(self.url, 503, "Backend.max_conn reached", {}, io.BytesIO())

    @patch("fetch_schemas.time.sleep")
    @patch("fetch_schemas.urlopen")
    def test_retry_transient_reads(self, request, sleep):
        partial = io.BytesIO()
        partial.read = Mock(side_effect=IncompleteRead(b"partial"))
        request.side_effect = [self.unavailable(), URLError(TimeoutError()), partial, io.BytesIO(b"complete")]
        with contextlib.redirect_stderr(io.StringIO()) as log:
            self.assertEqual(fetch_schemas.download(self.url), b"complete")
        self.assertIn("HTTP 503", log.getvalue())
        self.assertEqual(request.call_args_list, [call(self.url, timeout=30)] * 4)
        self.assertEqual(sleep.call_args_list, [call(1), call(2), call(4)])
        self.assertTrue(partial.closed)

    @patch("fetch_schemas.time.sleep")
    @patch("fetch_schemas.urlopen")
    def test_permanent_errors_abort_immediately(self, request, sleep):
        for error in (HTTPError(self.url, 404, "missing", {}, io.BytesIO()),
                      URLError(ssl.SSLCertVerificationError("invalid certificate"))):
            with self.subTest(error=error):
                request.reset_mock()
                request.side_effect = error
                with self.assertRaises(URLError) as caught:
                    fetch_schemas.download(self.url)
                self.assertIs(caught.exception, error)
                request.assert_called_once()
                sleep.assert_not_called()

    @patch("fetch_schemas.time.sleep")
    @patch("fetch_schemas.urlopen")
    def test_persistent_outage_does_not_publish_partial_inventory(self, request, sleep):
        request.side_effect = [io.BytesIO(b"flux")] + [self.unavailable() for _ in range(4)]
        with tempfile.TemporaryDirectory() as directory:
            output = pathlib.Path(directory)
            with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(HTTPError) as caught:
                fetch_schemas.export(output, "fixture")
            self.assertEqual(caught.exception.code, 503)
            self.assertEqual(list(output.iterdir()), [])
            self.assertEqual(request.call_count, 5)
            self.assertEqual(sleep.call_count, 3)


spec=importlib.util.spec_from_file_location('validator',pathlib.Path(__file__).with_name('validate-custom-resources.py'))
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
class ResourceValidation(unittest.TestCase):
    def test_upstream_equality_enum_remains_a_string(self):
        schema=next(module.documents('type: string\nenum:\n  - =\n  - "!="\n'))
        self.assertEqual(schema['enum'],['=','!='])
        module.jsonschema.Draft7Validator(schema).validate('=')
        with self.assertRaises(module.jsonschema.ValidationError):
            module.jsonschema.Draft7Validator(schema).validate('unlisted')
        with self.assertRaises(yaml.constructor.ConstructorError):
            list(module.documents('!!python/object:unsafe {}'))

    def test_missing_and_invalid_resources_fail_closed(self):
        with tempfile.TemporaryDirectory() as directory:
            root=pathlib.Path(directory);schemas=root/'schemas';renders=root/'renders';schemas.mkdir();renders.mkdir()
            resource={'apiVersion':'test.example/v1','kind':'Fixture','spec':{'replicas':2}}
            path=renders/'fixture.template';path.write_text(yaml.safe_dump(resource))
            with contextlib.redirect_stdout(io.StringIO()):self.assertEqual(module.main(schemas,renders),1)
            crd={'kind':'CustomResourceDefinition','spec':{'group':'test.example','names':{'kind':'Fixture'},'versions':[{'name':'v1','schema':{'openAPIV3Schema':{'type':'object','properties':{'spec':{'type':'object','required':['replicas'],'properties':{'replicas':{'type':'integer','minimum':1}}}}}}}]}}
            (schemas/'test.yaml').write_text(yaml.safe_dump(crd))
            with contextlib.redirect_stdout(io.StringIO()):self.assertEqual(module.main(schemas,renders),0)
            resource['spec']['replicas']='invalid';path.write_text(yaml.safe_dump(resource))
            with contextlib.redirect_stdout(io.StringIO()):self.assertEqual(module.main(schemas,renders),1)
if __name__=='__main__':unittest.main()
