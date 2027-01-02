import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseIp,
  formatIp,
  isValidIp,
  parseMask,
  prefixToMask,
  maskToPrefix,
  sameSubnet,
  networkOf,
  isNetworkAddress,
  isSpecialUseIp,
} from '../src/core/ip.js';

test('parseIp：合法与非法 IPv4', () => {
  assert.equal(parseIp('192.168.1.10'), 3232235786);
  assert.equal(parseIp('0.0.0.0'), 0);
  assert.equal(parseIp('255.255.255.255'), 4294967295);
  assert.equal(parseIp('  10.0.0.1  '), 167772161);
  assert.equal(parseIp('256.1.1.1'), null);
  assert.equal(parseIp('192.168.01.1'), null);
  assert.equal(parseIp('192.168.1'), null);
  assert.equal(parseIp('192.168.1.1.1'), null);
  assert.equal(parseIp('a.b.c.d'), null);
  assert.equal(parseIp(''), null);
  assert.equal(parseIp(null), null);
});

test('formatIp 与 parseIp 互逆', () => {
  for (const ip of ['192.168.1.10', '10.0.0.2', '255.255.255.252', '0.0.0.0']) {
    assert.equal(formatIp(parseIp(ip)), ip);
  }
});

test('parseMask：连续掩码、前缀换算', () => {
  assert.deepEqual(parseMask('255.255.255.0'), { mask: 0xffffff00, prefix: 24 });
  assert.deepEqual(parseMask('255.255.255.252'), { mask: 0xfffffffc, prefix: 30 });
  assert.deepEqual(parseMask('255.255.255.255'), { mask: 0xffffffff, prefix: 32 });
  assert.deepEqual(parseMask('0.0.0.0'), { mask: 0, prefix: 0 });
  assert.equal(parseMask('255.255.0.255'), null);
  assert.equal(parseMask('255.255.255.1'), null);
  assert.equal(parseMask('abc'), null);
});

test('prefixToMask 与 maskToPrefix', () => {
  assert.equal(prefixToMask(24), '255.255.255.0');
  assert.equal(prefixToMask(30), '255.255.255.252');
  assert.equal(prefixToMask(0), '0.0.0.0');
  assert.equal(prefixToMask(32), '255.255.255.255');
  assert.equal(prefixToMask(33), null);
  assert.equal(prefixToMask(-1), null);
  assert.equal(prefixToMask(1.5), null);
  assert.equal(maskToPrefix('255.255.255.252'), 30);
});

test('sameSubnet：同网段判断', () => {
  assert.equal(sameSubnet('192.168.1.10', '192.168.1.20', '255.255.255.0'), true);
  assert.equal(sameSubnet('192.168.1.10', '192.168.2.10', '255.255.255.0'), false);
  // 掩码写错：/16 会误判 192.168.2.10 为同网段
  assert.equal(sameSubnet('192.168.1.10', '192.168.2.10', '255.255.0.0'), true);
  // 10.0.0.1 与 10.0.0.2 在 /30 内同网段，10.0.0.1 与 10.0.0.4 不同
  assert.equal(sameSubnet('10.0.0.1', '10.0.0.2', '255.255.255.252'), true);
  assert.equal(sameSubnet('10.0.0.1', '10.0.0.4', '255.255.255.252'), false);
  assert.equal(sameSubnet('bad', '192.168.1.20', '255.255.255.0'), false);
});

test('networkOf / isNetworkAddress', () => {
  assert.equal(formatIp(networkOf('192.168.1.10', '255.255.255.0')), '192.168.1.0');
  assert.equal(isNetworkAddress('192.168.1.0', '255.255.255.0'), true);
  assert.equal(isNetworkAddress('192.168.1.10', '255.255.255.0'), false);
});

test('isSpecialUseIp：特殊地址识别', () => {
  assert.equal(isSpecialUseIp('0.0.0.0'), true);
  assert.equal(isSpecialUseIp('255.255.255.255'), true);
  assert.equal(isSpecialUseIp('224.0.0.1'), true);
  assert.equal(isSpecialUseIp('127.0.0.1'), true);
  assert.equal(isSpecialUseIp('192.168.1.10'), false);
});

test('isValidIp', () => {
  assert.equal(isValidIp('192.168.1.1'), true);
  assert.equal(isValidIp('192.168.1.256'), false);
});
