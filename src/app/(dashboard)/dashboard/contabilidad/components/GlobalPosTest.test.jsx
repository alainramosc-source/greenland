import React from 'react';
import {render,screen,fireEvent} from '@testing-library/react';
import GlobalPosTest from './GlobalPosTest';
const mockRpc=jest.fn();
jest.mock('@/utils/supabase/client',()=>({createClient:()=>({rpc:mockRpc})}));
test('monthly POS uses a server snapshot, requires confirmation and only checks status after timeout',async()=>{
 const issue=jest.fn().mockResolvedValueOnce({ok:false,error:'Pendiente'}).mockResolvedValueOnce({ok:true,data:{uuid:'confirmed',series:'L',folio:1}});
 const onDone=jest.fn();
 const props={series:{id:'series',series:'L'},scope:'test',issue,onDone};
 mockRpc.mockResolvedValueOnce({data:{items:[{id:1,ticket:'T1',gross:116,reason:'invoiced'},{id:2,ticket:'T2',gross:232,reason:'eligible'}],count:1,total:232,form:'01',snapshot:'cut',excluded:1,blocked:0}})
 .mockResolvedValueOnce({data:{state:'reserved'}});
 const first=render(<GlobalPosTest {...props}/>);
 fireEvent.click(screen.getByText('Revisar mes'));
 expect(await screen.findByText('Ya facturado')).toBeTruthy();
 fireEvent.click(screen.getByText(/Reservar todos/));
 const emit=await screen.findByText('Emitir global TEST');
 expect(emit.disabled).toBe(true);
 expect(mockRpc.mock.calls[1][1].p_snapshot).toBe('cut');
 fireEvent.click(screen.getByRole('checkbox'));
 fireEvent.click(emit);
 await screen.findByText('Pendiente');
 first.unmount();
 render(<GlobalPosTest {...props}/>);
 fireEvent.click(await screen.findByText('Consultar resultado'));
 await screen.findByText(/confirmed/);
 expect(issue.mock.calls.map(([b])=>b.action)).toEqual(['issue','status']);
 expect(issue.mock.calls[0][0].request_id).toBe(issue.mock.calls[1][0].request_id);
});