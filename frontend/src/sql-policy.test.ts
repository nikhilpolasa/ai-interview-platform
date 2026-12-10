import { describe,it,expect } from 'vitest';
import { sameRows,validateSelect } from './sql-policy';
describe('read-only SQL boundary and deterministic comparison',()=>{
 it('allows supported query forms and ignores quoted/commented delimiters',()=>{for(const query of ['SELECT 1;',"SELECT ';DELETE' AS value -- DROP",'WITH c AS (SELECT 1) SELECT * FROM c','SELECT id, COUNT(*) FROM orders GROUP BY id HAVING COUNT(*)>1','SELECT RANK() OVER (PARTITION BY id ORDER BY amount) FROM orders','SELECT * FROM customers WHERE id IN (SELECT customer_id FROM orders)'])expect(validateSelect(query)).toBe(query);});
 it('rejects mutation, attachments, multiple statements and resource-amplifying blobs',()=>{for(const query of ['DELETE FROM orders','SELECT 1; SELECT 2','WITH c AS (DELETE FROM orders) SELECT * FROM c',"ATTACH 'file' AS other",'PRAGMA journal_mode','SELECT load_extension(1)','SELECT randomblob(99999999)','x'.repeat(3001)])expect(()=>validateSelect(query)).toThrow();});
 it('uses typed multisets preserving duplicate counts, nulls and empty results',()=>{expect(sameRows([[1,null],[2,'a']],[[2,'a'],[1,null]])).toBe(true);expect(sameRows([[1],[1]],[[1]])).toBe(false);expect(sameRows([[null]],[[0]])).toBe(false);expect(sameRows([[1]],[['1']])).toBe(false);expect(sameRows([],[])).toBe(true);});
});
