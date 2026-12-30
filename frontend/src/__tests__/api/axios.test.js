import api from '../../api/axios';
import { ACCOUNT_HEADER, accountHeaders } from '../../utils/accountScope';

describe('API session headers', () => {
    afterEach(() => {
        document.cookie = 'csrf-token=; Max-Age=0; Path=/';
    });

    it.each(['get', 'post'])('preserves credentials and account scope for %s', async (method) => {
        document.cookie = 'csrf-token=test%2Bvalue; Path=/';
        const response = await api.request({
            method,
            url: '/api/cards',
            headers: accountHeaders(42),
            adapter: async (config) => ({ config, status: 200, data: {} }),
        });
        const { headers, withCredentials } = response.config;
        expect(withCredentials).toBe(true);
        expect(headers.get(ACCOUNT_HEADER)).toBe('42');
        expect(headers.get('X-CSRF-Token')).toBe(method === 'post' ? 'test+value' : undefined);
    });
});
